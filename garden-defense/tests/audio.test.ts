import assert from "node:assert/strict";
import { test } from "node:test";
import { AudioEngine, type AudioBuses, type PlayOptions } from "../src/audio/AudioEngine.ts";
import { GameAudio, ZOMBIE_VOICES } from "../src/audio/GameAudio.ts";
import { SFX, SFX_GAP } from "../src/audio/sfx.ts";
import { EventBus } from "../src/core/EventBus.ts";
import type { GameEvents } from "../src/core/events.ts";
import type { ActiveEnemy } from "../src/enemies/EnemySystem.ts";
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
  d.events.emit("level:won", {
    levelId: "level-5",
    number: 5,
    stars: 3,
    plantsLost: 0,
    defeated: 71,
    gathered: 0,
    time: 1,
    firstClear: true,
    improved: true,
    unlocked: null,
    plant: null,
  });
  d.events.emit("level:lost", { levelId: "level-5", number: 5, defeated: 1 });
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
