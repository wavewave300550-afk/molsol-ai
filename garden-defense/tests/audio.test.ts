import assert from "node:assert/strict";
import { test } from "node:test";
import { AudioEngine, type AudioBuses, type PlayOptions } from "../src/audio/AudioEngine.ts";
import { GameAudio, ZOMBIE_VOICES } from "../src/audio/GameAudio.ts";
import { SFX, SFX_GAP } from "../src/audio/sfx.ts";
import { lastVariant } from "../src/audio/sfxCharacters.ts";
import { PHASE8_SFX, PHASE8_SFX_GAP, PHASE8_VARIANTS } from "../src/audio/sfxPhase8.ts";
import type { SfxContext, SfxRecipe } from "../src/audio/synth.ts";
import { HUP_ACCENT } from "../src/audio/voices/acrobat.ts";
import { EventBus } from "../src/core/EventBus.ts";
import type { GameEvents } from "../src/core/events.ts";
import type { ActiveEnemy, LeapState } from "../src/enemies/EnemySystem.ts";
import type { TileRecord } from "../src/grid/GridModel.ts";
import { AUDIO_SETTINGS_KEY, AudioSettings, DEFAULTS } from "../src/ui/AudioSettings.ts";
import { memoryStorage } from "./support/autoplay.ts";

/** Stands in for the audio engine's volume controls. */
function controls() {
  return {
    muted: false,
    musicVolume: 1,
    sfxVolume: 1,
    unlocked: 0,
    setMuted(m: boolean) {
      this.muted = m;
    },
    setMusicVolume(v: number) {
      this.musicVolume = Math.max(0, Math.min(1, v));
    },
    setSfxVolume(v: number) {
      this.sfxVolume = Math.max(0, Math.min(1, v));
    },
    unlock() {
      this.unlocked++;
    },
  };
}

test("audio settings start from sensible defaults and are remembered", () => {
  const storage = memoryStorage();
  const a = controls();
  const settings = new AudioSettings(a, storage);
  assert.equal(settings.music, DEFAULTS.music);
  assert.equal(settings.sfx, DEFAULTS.sfx);
  assert.equal(settings.muted, false);
  const changes: unknown[] = [];
  settings.onChange((c) => changes.push(c));
  settings.setMusic(0.25);
  settings.setSfx(0.6);
  settings.setMuted(true);
  assert.equal(changes.length, 3);
  // A fresh visit picks them up again.
  const b = controls();
  const again = new AudioSettings(b, storage);
  assert.equal(again.music, 0.25);
  assert.equal(again.sfx, 0.6);
  assert.equal(again.muted, true);
  assert.deepEqual(JSON.parse(storage.getItem(AUDIO_SETTINGS_KEY)!), { version: 1, muted: true, music: 0.25, sfx: 0.6 });
  // Unmuting wakes sound up (it is a user gesture).
  again.toggle();
  assert.equal(again.muted, false);
  assert.ok(b.unlocked > 0);
});

test("audio settings: the old mute switch carries over, bad data falls back, values are clamped", () => {
  const legacy = memoryStorage();
  legacy.setItem("sprout-siege:muted", "1");
  assert.equal(new AudioSettings(controls(), legacy, { legacyMuteKey: "sprout-siege:muted" }).muted, true);

  const corrupt = memoryStorage();
  corrupt.setItem(AUDIO_SETTINGS_KEY, "{not json");
  const s = new AudioSettings(controls(), corrupt);
  assert.equal(s.music, DEFAULTS.music);

  const odd = memoryStorage();
  odd.setItem(AUDIO_SETTINGS_KEY, JSON.stringify({ music: 7, sfx: "loud", muted: "yes" }));
  const o = new AudioSettings(controls(), odd);
  assert.equal(o.music, 1);
  assert.equal(o.sfx, DEFAULTS.sfx);
  assert.equal(o.muted, false);

  // Storage that throws (private mode) still works for the visit.
  const broken = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
  };
  const p = new AudioSettings(controls(), broken);
  p.setMusic(0.4);
  assert.equal(p.music, 0.4);
});

test("the audio engine stays silent and safe before the first gesture (and outside a browser)", () => {
  const engine = new AudioEngine();
  assert.equal(engine.ready, false);
  assert.equal(engine.play("shoot"), false);
  assert.equal(engine.playNamed("no-such-sound"), false);
  engine.setMusicVolume(2);
  engine.setSfxVolume(-1);
  assert.equal(engine.musicVolume, 1);
  assert.equal(engine.sfxVolume, 0);
  assert.equal(engine.buses, null);
  engine.dispose();
});

test("every sound has a recipe and every rate limit belongs to a real sound", () => {
  for (const name of Object.keys(SFX_GAP)) assert.ok(name in SFX, `${name} has a recipe`);
  for (const [name, recipe] of Object.entries(SFX)) assert.equal(typeof recipe, "function", name);
});

/** A sound director wired to stand-ins: a recording sound output, music and ambience. */
function director() {
  const events = new EventBus<GameEvents>();
  const played: { name: string; options: PlayOptions }[] = [];
  let ready: ((buses: AudioBuses) => void) | null = null;
  const music = {
    track: null as string | null,
    intensity: 0,
    muffled: false,
    stingers: [] as string[],
    play(track: "menu" | "garden" | null) {
      this.track = track;
    },
    setIntensity(level: 0 | 1 | 2) {
      this.intensity = level;
    },
    playStinger(name: "victory" | "defeat") {
      this.stingers.push(name);
      this.track = null;
      return 8;
    },
    setMuffled(m: boolean) {
      this.muffled = m;
    },
    dispose() {},
  };
  const ambience = {
    started: false,
    lively: 0,
    muffled: false,
    start() {
      this.started = true;
    },
    stop() {
      this.started = false;
    },
    setLiveliness(a: number) {
      this.lively = a;
    },
    setMuffled(m: boolean) {
      this.muffled = m;
    },
    dispose() {},
  };
  const enemies: ActiveEnemy[] = [];
  let seed = 37;
  const random = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  let scene: "morning" | "dusk" | null = null;
  const audio = new GameAudio({
    sound: {
      playNamed: (name, options = {}) => {
        played.push({ name, options });
        return true;
      },
      onReady: (fn) => {
        ready = fn;
        return () => undefined;
      },
    },
    events,
    enemies: () => enemies,
    isActive: (e) => !e.health.dead,
    scene: () => scene,
    createMusic: () => music,
    createAmbience: () => ambience,
    random,
  });
  const fakeEnemy = (id: number, speciesId: string, x: number, enraged = false) =>
    ({
      id,
      x,
      row: 2,
      species: { id: speciesId },
      health: { dead: false },
      model: { stride: 1, targetable: true, enraged },
    }) as unknown as ActiveEnemy;
  return {
    events,
    played,
    names: () => played.map((p) => p.name),
    music,
    ambience,
    audio,
    enemies,
    fakeEnemy,
    wake: () => ready!({} as AudioBuses),
    setScene: (s: typeof scene) => (scene = s),
  };
}

test("the soundtrack follows the game: menu theme, garden theme, wave intensity, pause muffle, end pieces", () => {
  const d = director();
  d.events.emit("session:state", { state: "menu", levelId: null });
  assert.equal(d.music.track, null, "nothing before sound can start");
  d.wake();
  assert.equal(d.music.track, "menu", "the menu theme once sound starts");
  assert.ok(d.ambience.started, "the garden ambience fades in");
  d.setScene("dusk");
  d.events.emit("session:state", { state: "playing", levelId: "level-5" });
  d.events.emit("level:started", { levelId: "level-5", number: 5, name: "x" });
  assert.equal(d.music.track, "garden");
  assert.equal(d.ambience.lively, 0.3, "fewer birds at dusk");
  const wave = { wave: 3, waves: 8, big: true, final: false, count: 9 };
  d.events.emit("wave:incoming", wave);
  assert.equal(d.music.intensity, 1, "a big wave raises the stakes");
  d.enemies.push(d.fakeEnemy(1, "wanderer", 5));
  d.audio.update(0.1);
  assert.equal(d.music.intensity, 1, "still busy");
  d.enemies.length = 0;
  d.audio.update(0.1);
  assert.equal(d.music.intensity, 0, "calm again once the lawn is clear");
  d.events.emit("wave:incoming", { ...wave, final: true });
  assert.equal(d.music.intensity, 2, "the final wave is the most urgent");
  d.events.emit("session:state", { state: "paused", levelId: "level-5" });
  assert.ok(d.music.muffled && d.ambience.muffled, "muffled while paused");
  d.events.emit("session:state", { state: "playing", levelId: "level-5" });
  assert.ok(!d.music.muffled);
  d.events.emit("level:ending", { levelId: "level-5", result: "won", row: null });
  assert.equal(d.music.track, null, "the loop stops for the finish");
  assert.deepEqual(d.music.stingers, ["victory"], "the victory piece starts the moment the level is won");
  d.events.emit("level:ending", { levelId: "level-5", result: "lost", row: 2 });
  assert.deepEqual(d.music.stingers, ["victory", "defeat"]);
});

test("zombies sound like themselves: the Diva's scream and wig, thorns, deaths, steps", () => {
  const d = director();
  d.wake();
  d.events.emit("enemy:enraged", { id: 3, speciesId: "diva", row: 1, x: 4, tantrum: 1.6 });
  assert.deepEqual(d.names(), ["divaScream"]);
  // The wig flumps when it actually touches the lawn.
  d.events.emit("enemy:dropped", { id: 3, speciesId: "diva", item: "wig", x: 3.4 });
  assert.deepEqual(d.names(), ["divaScream", "wigLand"]);
  d.played.length = 0;
  d.events.emit("plant:reflected", { plantId: 1, enemyId: 3, speciesId: "thorn-bastion", enemySpeciesId: "diva", row: 1, x: 2, amount: 7 });
  assert.deepEqual(d.names(), ["thornPrick", "zombieOuch"]);
  assert.equal(d.played[1]!.options.pitch, ZOMBIE_VOICES.diva!.ouch, "her own 'ow!'");
  d.played.length = 0;
  d.events.emit("enemy:died", { id: 3, speciesId: "diva", row: 1 });
  d.events.emit("enemy:died", { id: 4, speciesId: "wanderer", row: 1 });
  d.events.emit("enemy:step", { id: 4, speciesId: "diva", x: 1, stomp: true });
  d.events.emit("plant:ignited", { plantId: 2, speciesId: "burst-balsam", row: 2, x: 0, fuse: 0.9 });
  d.events.emit("plant:burst", { plantId: 2, speciesId: "burst-balsam", row: 2, col: 4, x: 0, hits: 2, defeated: 2 });
  d.events.emit("plant:attack", { plantId: 5, row: 2, speciesId: "sticky-dew", kind: "dew", x: -4 });
  d.events.emit("plant:attack", { plantId: 6, row: 2, speciesId: "seed-blaster", kind: "seed", x: -4 });
  d.events.emit("projectile:hit", { enemyId: 4, row: 2, x: 3, kind: "dew", killed: false });
  d.events.emit("shovel:armed", { armed: true });
  assert.deepEqual(d.names(), ["divaDeath", "zombieDeath", "divaStomp", "balsamFuse", "balsamBurst", "dewShoot", "dewSplat", "shovelPick"]);
});

test("footsteps thin out in a crowd, and only one zombie mumbles at a time", () => {
  const d = director();
  d.wake();
  for (let i = 0; i < 12; i++) d.enemies.push(d.fakeEnemy(i + 1, i % 3 ? "wanderer" : "diva", 8 - i, i === 0));
  for (let i = 0; i < 200; i++) d.events.emit("enemy:step", { id: 1 + (i % 12), speciesId: "wanderer", x: 0, stomp: false });
  const steps = d.names().filter((n) => n === "wandererStep").length;
  assert.ok(steps < 140 && steps > 50, `${steps} of 200 steps heard in a crowd of 12`);
  d.played.length = 0;
  // A minute of a busy lawn: voices come one at a time, never a chorus.
  for (let i = 0; i < 600; i++) d.audio.update(0.1);
  const voices = d.names().filter((n) => /Groan|Voice|Rage/.test(n));
  assert.ok(voices.length >= 15 && voices.length <= 40, `${voices.length} mumbles a minute`);
  assert.ok(voices.includes("divaVoice") && voices.includes("wandererGroan"), "each in their own voice");
});

// ------------------------------------------------------------------ Phase 8 sounds
// Node has no Web Audio, so the recipes run against a recording stand-in that
// checks what a browser would reject and whether anything can be heard.

class FakeParam {
  value: number;
  /** [time, end, value] of every automation event (a curve's value is its peak). */
  readonly events: [number, number, number][] = [];
  readonly owner: FakeNode;

  constructor(owner: FakeNode, value: number) {
    this.owner = owner;
    this.value = value;
  }

  private add(time: number, end: number, value: number): this {
    assert.ok(Number.isFinite(time) && Number.isFinite(end) && Number.isFinite(value), `${this.owner.kind}: automation must be finite`);
    for (const [t0, t1] of this.events) assert.ok(!(time > t0 && time < t1 && t1 > t0), `${this.owner.kind}: automation inside a value curve`);
    this.events.push([time, end, value]);
    return this;
  }

  setValueAtTime(v: number, t: number) {
    return this.add(t, t, v);
  }

  linearRampToValueAtTime(v: number, t: number) {
    return this.add(t, t, v);
  }

  exponentialRampToValueAtTime(v: number, t: number) {
    assert.ok(v > 0, `${this.owner.kind}: exponential ramp to ${v}`);
    return this.add(t, t, v);
  }

  setTargetAtTime(v: number, t: number) {
    return this.add(t, t, v);
  }

  setValueCurveAtTime(values: ArrayLike<number>, t: number, duration: number) {
    assert.ok(values.length >= 2 && duration > 0, `${this.owner.kind}: bad value curve`);
    let peak = 0;
    for (let i = 0; i < values.length; i++) {
      assert.ok(Number.isFinite(values[i]), `${this.owner.kind}: curve value ${values[i]}`);
      peak = Math.max(peak, Math.abs(values[i]));
    }
    for (const [t0] of this.events) assert.ok(!(t0 > t && t0 < t + duration), `${this.owner.kind}: value curve over an event`);
    return this.add(t, t + duration, peak);
  }

  /** The loudest value it ever takes. */
  get peak(): number {
    return Math.max(Math.abs(this.value), ...this.events.map((e) => Math.abs(e[2])));
  }
}

class FakeNode {
  readonly kind: string;
  readonly outputs: (FakeNode | FakeParam)[] = [];
  readonly params: FakeParam[] = [];

  constructor(ctx: FakeAudio, kind: string) {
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

  disconnect(): void {}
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
    assert.notEqual(this.startAt, null, `${this.kind} stopped before it started`);
    this.stopAt = when;
  }
}

class FakeOsc extends FakeSource {
  type = "sine";
  readonly frequency = this.param(440);
  readonly detune = this.param(0);
  setPeriodicWave(): void {}
}

class FakeBuffer extends FakeSource {
  buffer: unknown = null;
  loop = false;
  readonly playbackRate = this.param(1);
}

class FakeGain extends FakeNode {
  readonly gain = this.param(1);
}

class FakeFilter extends FakeNode {
  type = "lowpass";
  readonly frequency = this.param(350);
  readonly Q = this.param(1);
  readonly gain = this.param(0);
}

class FakeShaper extends FakeNode {
  curve: Float32Array | null = null;
}

class FakeAudio {
  readonly sampleRate = 44100;
  readonly currentTime = 0;
  readonly nodes: FakeNode[] = [];
  createGain = () => new FakeGain(this, "gain");
  createBiquadFilter = () => new FakeFilter(this, "biquad");
  createOscillator = () => new FakeOsc(this, "oscillator");
  createBufferSource = () => new FakeBuffer(this, "bufferSource");
  createWaveShaper = () => new FakeShaper(this, "waveShaper");
  createPeriodicWave = (real: ArrayLike<number>, imag: ArrayLike<number>) => ({ real, imag });
}

/** Runs `fn` with a seeded Math.random (mulberry32), so every check is repeatable. */
function seededRandom<T>(seed: number, fn: () => T): T {
  const original = Math.random;
  let a = seed >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  try {
    return fn();
  } finally {
    Math.random = original;
  }
}

/** Schedules one play of `recipe` on a stand-in context and checks it the way a browser (and an ear) would. */
function render(label: string, recipe: SfxRecipe, range: readonly [number, number], pitch = 1, at = 2.5): { ctx: FakeAudio; duration: number } {
  const ctx = new FakeAudio();
  const out = ctx.createGain();
  ctx.nodes.length = 0; // the output belongs to the engine
  const duration = recipe({ ctx, out, noise: { duration: 1 }, at, pitch } as unknown as SfxContext);
  assert.ok(Number.isFinite(duration) && duration >= range[0] && duration <= range[1], `${label}: length ${duration} outside ${range}`);
  assert.ok(ctx.nodes.length <= 40, `${label}: ${ctx.nodes.length} nodes (keep it cheap)`);
  const sources = ctx.nodes.filter((n): n is FakeSource => n instanceof FakeSource);
  assert.ok(sources.length > 0, `${label}: no sources`);
  for (const src of sources) {
    assert.ok(src.startAt !== null && src.stopAt !== null, `${label}: a ${src.kind} is never started or stopped`);
    assert.ok(src.startAt >= at - 1e-9 && src.stopAt > src.startAt, `${label}: a ${src.kind} runs backwards or early`);
    assert.ok(src.stopAt <= at + duration + 0.05 + 1e-9, `${label}: a ${src.kind} outlives the sound (${(src.stopAt - at).toFixed(3)} s)`);
  }
  for (const node of ctx.nodes) {
    for (const p of node.params) {
      assert.ok(Number.isFinite(p.value), `${label}: ${node.kind} value ${p.value}`);
      for (const [t] of p.events) assert.ok(t >= at - 1e-9, `${label}: ${node.kind} automation before the sound starts`);
    }
  }
  // Everything leads to the output; and some source reaches it through gains that open up (it is not silent).
  const leads = (n: FakeNode, open: boolean, seen: Set<FakeNode>): boolean => {
    if (n === out) return true;
    if (seen.has(n)) return false;
    seen.add(n);
    if (open && n instanceof FakeGain && n.gain.peak < 1e-4) return false;
    return n.outputs.some((d) => (d instanceof FakeParam ? !open && leads(d.owner, open, seen) : leads(d, open, seen)));
  };
  for (const n of ctx.nodes) assert.ok(leads(n, false, new Set()), `${label}: a ${n.kind} is not connected to the output`);
  assert.ok(sources.some((src) => leads(src, true, new Set())), `${label}: nothing can be heard`);
  return { ctx, duration };
}

/** Length ranges (seconds) of the Phase 8 sounds. */
const PHASE8_RANGES: Record<keyof typeof PHASE8_SFX, readonly [number, number]> = {
  samaraThrow: [0.7, 0.95],
  samaraTurn: [0.45, 0.55],
  samaraHit: [0.08, 0.16],
  samaraCatch: [0.15, 0.25],
  samaraDrop: [0.35, 0.45],
  pitcherLunge: [0.35, 0.45],
  pitcherGulp: [0.9, 1.1],
  pitcherChew: [0.5, 0.95],
  pitcherMmm: [0.8, 0.9],
  pitcherGurgle: [0.35, 1.0],
  pitcherBurp: [1.05, 1.2],
  pitcherPardon: [0.4, 0.5],
  mimosaFold: [0.3, 0.4],
  shieldShimmer: [0.9, 1.0],
  shockWhumf: [0.45, 0.55],
  shieldBlock: [0.3, 0.4],
  zombieMmph: [0.28, 0.36],
  zombieWhoa: [0.38, 0.48],
  acrobatVoice: [0.4, 1.0],
  acrobatStep: [0.12, 0.2],
  acrobatHup: [0.45, 0.55],
  springBoing: [0.45, 0.55],
  acrobatCrash: [0.55, 0.7],
  acrobatOof: [0.25, 0.35],
  acrobatTaDa: [0.95, 1.1],
  acrobatDeath: [1.35, 1.55],
};
const PHASE8_NAMES = Object.keys(PHASE8_SFX) as (keyof typeof PHASE8_SFX)[];

test("Phase 8 sounds are in the game's sound table, each with a sensible repeat gap", () => {
  assert.deepEqual([...PHASE8_NAMES].sort(), Object.keys(PHASE8_RANGES).sort());
  for (const name of PHASE8_NAMES) {
    assert.equal(SFX[name], PHASE8_SFX[name], `${name} reaches SFX`);
    const gap = PHASE8_SFX_GAP[name];
    assert.ok(gap !== undefined && gap > 0 && gap <= 1.5, `${name}: gap ${gap}`);
    assert.equal(SFX_GAP[name], gap);
  }
  // Rapid ones are rate limited; a shove's "whoa!" can't turn into a chorus.
  for (const name of ["samaraHit", "shieldBlock", "pitcherChew", "acrobatStep"] as const) assert.ok(PHASE8_SFX_GAP[name]! >= 0.05, name);
  assert.ok(PHASE8_SFX_GAP.zombieWhoa! >= 0.4);
  assert.ok(PHASE8_SFX_GAP.pitcherGurgle! >= 0.9, "gurgles never overlap themselves");
});

test("every Phase 8 sound renders: finite, cheap, on time, connected and audible", () => {
  for (const name of PHASE8_NAMES) {
    const pitches = name === "zombieMmph" || name === "zombieWhoa" ? [0.8, 0.95, 1.35] : [0.93, 1, 1.07];
    for (let seed = 1; seed <= 10; seed++) {
      for (const pitch of pitches) seededRandom(seed * 7919 + Math.round(pitch * 100), () => render(`${name} (seed ${seed}, pitch ${pitch})`, PHASE8_SFX[name], PHASE8_RANGES[name], pitch, 1 + seed * 0.29));
    }
  }
});

test("every variant of the Acrobat's voice and steps and of the pitcher's gurgles renders on its own, and all of them get played", () => {
  const minimum: Record<keyof typeof PHASE8_VARIANTS, number> = { acrobatVoice: 5, acrobatStep: 3, pitcherGurgle: 3 };
  for (const [name, variants] of Object.entries(PHASE8_VARIANTS) as [keyof typeof PHASE8_VARIANTS, Record<string, SfxRecipe>][]) {
    const keys = Object.keys(variants);
    assert.ok(keys.length >= minimum[name], `${name} has ${keys.length} variants`);
    for (const [variant, recipe] of Object.entries(variants)) {
      for (let seed = 1; seed <= 6; seed++) seededRandom(seed * 104729, () => render(`${name}.${variant} (seed ${seed})`, recipe, PHASE8_RANGES[name], 0.94 + seed * 0.02));
    }
    const picked = seededRandom(31 + name.length, () =>
      Array.from({ length: 60 }, () => {
        render(name, PHASE8_SFX[name], PHASE8_RANGES[name]);
        return lastVariant[name]!;
      }),
    );
    assert.deepEqual([...new Set(picked)].sort(), [...keys].sort(), `${name} played ${[...new Set(picked)]}`);
    for (let i = 1; i < picked.length; i++) assert.notEqual(picked[i], picked[i - 1], `${name} repeated ${picked[i]}`);
  }
});

test("the swallowed 'mmph!' and the shoved 'whoa!' follow the zombie's pitch", () => {
  for (const name of ["zombieMmph", "zombieWhoa"] as const) {
    const first = (pitch: number) =>
      seededRandom(7, () => {
        const { ctx } = render(name, PHASE8_SFX[name], PHASE8_RANGES[name], pitch, 0);
        return ctx.nodes.find((n): n is FakeOsc => n instanceof FakeOsc)!.frequency.events[0]![2];
      });
    const ratio = first(1.35) / first(0.8);
    assert.ok(ratio > 1.55 && ratio < 1.85, `${name}: pitch ratio ${ratio}`);
  }
});

const tileAt = (row: number, col: number, x: number): TileRecord => ({ id: `r${row}c${col}`, row, col, index: row * 9 + col, center: { x, y: 0, z: row * 2 }, plantable: false });
const leaping = (enemy: ActiveEnemy, takeoff: number, recover: number): void => {
  enemy.leap = { fromX: enemy.x, toX: enemy.x - 2, takeoff, air: 0.8, recover, time: 0, landed: false } satisfies LeapState;
};
const count = (names: string[], name: string) => names.filter((n) => n === name).length;

test("the Maple Cyclone: a whirring throw, slicing hits, a swell at the turn, a catch (or a soft fall)", () => {
  const d = director();
  d.wake();
  d.events.emit("plant:attack", { plantId: 1, row: 2, speciesId: "maple-cyclone", kind: "samara", x: -6 });
  d.events.emit("plant:attack", { plantId: 2, row: 2, speciesId: "seed-blaster", kind: "seed", x: -6 });
  for (let i = 0; i < 3; i++) d.events.emit("projectile:hit", { enemyId: 10 + i, row: 2, x: 2 + i * 0.4, kind: "samara", killed: i === 2 });
  d.events.emit("projectile:turned", { row: 2, x: 6, kind: "samara" });
  d.events.emit("projectile:returned", { plantId: 1, row: 2, x: -6, kind: "samara", caught: true });
  d.events.emit("projectile:returned", { plantId: 3, row: 2, x: -4, kind: "samara", caught: false });
  assert.deepEqual(d.names(), ["samaraThrow", "samaraHit", "samaraHit", "samaraHit", "samaraTurn", "samaraCatch", "samaraDrop"]);
  assert.ok(d.played[3]!.options.volume! > d.played[1]!.options.volume!, "the finishing slice is a touch louder");
  assert.ok(d.played[0]!.options.pan! < 0 && d.played[4]!.options.pan! > 0, "panned to where it happens");
});

test("the Devouring Pitcher: lunge, a muffled 'mmph!' instead of a groan, gulp-chew-mmm, sparse gurgles, then the burp", () => {
  const d = director();
  d.wake();
  d.enemies.push(d.fakeEnemy(7, "acrobat", -1));
  d.events.emit("plant:lunged", { plantId: 4, enemyId: 7, speciesId: "devouring-pitcher", row: 2, x: -2 });
  // Swallowing defeats the zombie first, then the plant reports the meal.
  d.events.emit("enemy:died", { id: 7, speciesId: "acrobat", row: 2, cause: "swallowed" });
  d.events.emit("plant:devoured", { plantId: 4, enemyId: 7, speciesId: "devouring-pitcher", enemySpeciesId: "acrobat", row: 2, x: -2, digest: 26 });
  assert.deepEqual(d.names(), ["pitcherLunge", "zombieMmph", "pitcherGulp", "pitcherChew", "pitcherMmm"]);
  assert.equal(d.played[1]!.options.pitch, ZOMBIE_VOICES.acrobat!.ouch, "his own muffled yelp");
  assert.ok(!d.names().includes("acrobatDeath") && !d.names().includes("zombieDeath"), "no defeat groan when swallowed");
  const chew = d.played[3]!.options.delay!;
  const mmm = d.played[4]!.options.delay!;
  assert.ok(chew > 0.5 && mmm > chew + 0.5, "gulp, then chewing, then 'mmm'");
  d.enemies.length = 0;
  d.played.length = 0;
  // Digesting: the odd gurgle, never two close together, none before the "mmm" or right before the burp.
  const times: number[] = [];
  for (let t = 0; t < 26; t += 0.1) {
    const before = d.played.length;
    d.audio.update(0.1);
    if (d.played.slice(before).some((p) => p.name === "pitcherGurgle")) times.push(t);
  }
  assert.ok(times.length >= 2 && times.length <= 7, `${times.length} gurgles in 26 s`);
  assert.ok(times[0]! >= 3, "quiet while chewing");
  assert.ok(times[times.length - 1]! <= 25, "quiet just before the burp");
  for (let i = 1; i < times.length; i++) assert.ok(times[i]! - times[i - 1]! >= 3.4, "sparse");
  assert.ok(d.played.every((p) => p.name === "pitcherGurgle" && p.options.volume! <= 0.8), "gurgles are quiet");
  d.played.length = 0;
  d.events.emit("plant:burped", { plantId: 4, speciesId: "devouring-pitcher", row: 2, x: -2 });
  assert.deepEqual(d.names(), ["pitcherBurp", "pitcherPardon"]);
  assert.ok(d.played[1]!.options.delay! >= 1, "the polite 'hm-hm' after the burp");
  d.played.length = 0;
  for (let i = 0; i < 300; i++) d.audio.update(0.1);
  assert.equal(count(d.names(), "pitcherGurgle"), 0, "an empty tummy is quiet");
});

test("gurgles: one at a time across all pitchers, and they stop when the plant is gone or the level ends or restarts", () => {
  const d = director();
  d.wake();
  const devour = (plantId: number, row: number, x: number) =>
    d.events.emit("plant:devoured", { plantId, enemyId: 100 + plantId, speciesId: "devouring-pitcher", enemySpeciesId: "wanderer", row, x, digest: 26 });
  const gurgles = (seconds: number) => {
    const times: number[] = [];
    for (let t = 0; t < seconds; t += 0.1) {
      const before = d.played.length;
      d.audio.update(0.1);
      if (d.played.slice(before).some((p) => p.name === "pitcherGurgle")) times.push(t);
    }
    return times;
  };
  for (let i = 0; i < 5; i++) devour(i + 1, i, -4 + i);
  const crowd = gurgles(20);
  assert.ok(crowd.length >= 2, "five full pitchers do gurgle");
  for (let i = 1; i < crowd.length; i++) assert.ok(crowd[i]! - crowd[i - 1]! >= 3.4, "never a chorus of tummies");

  // A level restart silences them.
  d.events.emit("level:started", { levelId: "level-9", number: 9, name: "x" });
  assert.equal(gurgles(30).length, 0, "restarted: quiet");

  // So does the level ending, going back to the menu, or the plant being eaten or dug up.
  devour(1, 0, -4);
  d.events.emit("level:ending", { levelId: "level-9", result: "lost", row: 0 });
  assert.equal(gurgles(30).length, 0, "level over: quiet");
  devour(1, 0, -4);
  d.events.emit("session:state", { state: "menu", levelId: null });
  assert.equal(gurgles(30).length, 0, "menu: quiet");
  devour(1, 0, -4);
  devour(2, 3, 2);
  d.events.emit("plant:died", { tile: tileAt(0, 2, -4), speciesId: "devouring-pitcher" });
  d.events.emit("plant:uprooted", { tile: tileAt(3, 5, 2), speciesId: "devouring-pitcher" });
  assert.equal(gurgles(30).length, 0, "gone: quiet");

  // While paused the battle (and this director) isn't updated: nothing gurgles and nothing is lost.
  devour(1, 0, -4);
  d.played.length = 0;
  d.events.emit("session:state", { state: "paused", levelId: "level-9" });
  assert.equal(count(d.names(), "pitcherGurgle"), 0);
  d.events.emit("session:state", { state: "playing", levelId: "level-9" });
  assert.ok(gurgles(12).length >= 1, "it carries on after the pause");
});

test("the Shy Mimosa: fold, whumf and shimmer; bites ping off the shield; one 'whoa!' per shockwave", () => {
  const d = director();
  d.wake();
  // The shockwave shoves (in the real order: the pushes, then the plant's event).
  for (let i = 0; i < 4; i++) d.events.emit("enemy:pushed", { id: i + 1, speciesId: i % 2 ? "diva" : "acrobat", row: 1 + (i % 3), x: 1 + i * 0.3 });
  d.events.emit("plant:sheltered", { plantId: 9, speciesId: "shy-mimosa", row: 2, x: -1, pushed: 4, shield: 6 });
  assert.deepEqual(d.names(), ["zombieWhoa", "mimosaFold", "shockWhumf", "shieldShimmer"]);
  assert.equal(d.played[0]!.options.pitch, ZOMBIE_VOICES.acrobat!.ouch, "the first one shoved says it");
  for (let i = 0; i < 3; i++) d.events.emit("plant:blocked", { plantId: 9, enemyId: 5, speciesId: "shy-mimosa", row: 2, x: -1 });
  assert.equal(count(d.names(), "shieldBlock"), 3);
  // A later shockwave gets its own "whoa!".
  d.audio.update(0.016);
  d.events.emit("enemy:pushed", { id: 6, speciesId: "wanderer", row: 2, x: 2 });
  d.events.emit("enemy:pushed", { id: 7, speciesId: "wanderer", row: 2, x: 2.5 });
  d.events.emit("plant:sheltered", { plantId: 9, speciesId: "shy-mimosa", row: 2, x: -1, pushed: 2, shield: 6 });
  assert.equal(count(d.names(), "zombieWhoa"), 2);
});

test("the Acrobat: squeaky steps, his own mumbles and defeat, 'hup!' on the take-off, a crash, 'oof!', then 'ta-da!' if he's still up", () => {
  const d = director();
  d.wake();
  d.events.emit("enemy:step", { id: 1, speciesId: "acrobat", x: 3, stomp: false });
  d.events.emit("enemy:step", { id: 2, speciesId: "someone-new", x: 3, stomp: false });
  assert.deepEqual(d.names(), ["acrobatStep", "wandererStep"], "unknown species still sound like the Wanderer");
  assert.equal(ZOMBIE_VOICES.acrobat!.ouch, 0.95);

  // Leaping over a plant: the "HUP!" lands on the take-off, with the spring.
  const acro = d.fakeEnemy(1, "acrobat", 4);
  leaping(acro, 0.45, 1.5);
  d.enemies.push(acro);
  d.played.length = 0;
  d.events.emit("enemy:vaulted", { id: 1, speciesId: "acrobat", row: 2, x: 4, over: "seed-blaster" });
  assert.deepEqual(d.names(), ["acrobatHup", "springBoing"]);
  assert.ok(Math.abs(d.played[0]!.options.delay! + HUP_ACCENT - 0.45) < 1e-9, "'HUP!' at the take-off");
  assert.equal(d.played[1]!.options.delay, 0.45);
  // No humming while flying through the air.
  for (let i = 0; i < 100; i++) d.audio.update(0.1);
  assert.equal(count(d.names(), "acrobatVoice"), 0);

  d.played.length = 0;
  d.events.emit("enemy:landed", { id: 1, speciesId: "acrobat", row: 2, x: 2 });
  assert.deepEqual(d.names(), ["acrobatCrash", "acrobatOof"]);
  acro.leap = null;
  d.audio.update(1);
  assert.equal(count(d.names(), "acrobatTaDa"), 0, "still getting up");
  d.audio.update(0.5);
  assert.equal(count(d.names(), "acrobatTaDa"), 1, "back on his feet: ta-da!");

  // Defeated while still woozy: no flourish.
  const second = d.fakeEnemy(2, "acrobat", 3);
  d.enemies.push(second);
  d.events.emit("enemy:landed", { id: 2, speciesId: "acrobat", row: 1, x: 3 });
  (second.health as { dead: boolean }).dead = true;
  d.events.emit("enemy:died", { id: 2, speciesId: "acrobat", row: 1 });
  for (let i = 0; i < 30; i++) d.audio.update(0.1);
  assert.equal(count(d.names(), "acrobatTaDa"), 1, "no ta-da from a defeated acrobat");
  assert.equal(count(d.names(), "acrobatDeath"), 1, "his own deflating wail");

  // A restart drops a pending flourish too.
  d.events.emit("enemy:landed", { id: 1, speciesId: "acrobat", row: 2, x: 2 });
  d.events.emit("level:started", { levelId: "level-9", number: 9, name: "x" });
  for (let i = 0; i < 30; i++) d.audio.update(0.1);
  assert.equal(count(d.names(), "acrobatTaDa"), 1);

  // A leaper without a voice of its own just springs and lands.
  d.played.length = 0;
  d.events.emit("enemy:vaulted", { id: 5, speciesId: "someone-new", row: 2, x: 4, over: "seed-blaster" });
  d.events.emit("enemy:landed", { id: 5, speciesId: "someone-new", row: 2, x: 2 });
  assert.deepEqual(d.names(), ["springBoing", "acrobatCrash"]);

  // On a busy lawn he mumbles in his own voice.
  d.played.length = 0;
  d.enemies.length = 0;
  for (let i = 0; i < 4; i++) d.enemies.push(d.fakeEnemy(20 + i, "acrobat", 6 - i));
  for (let i = 0; i < 400; i++) d.audio.update(0.1);
  assert.ok(count(d.names(), "acrobatVoice") >= 8, "acrobat mumbles");
});
