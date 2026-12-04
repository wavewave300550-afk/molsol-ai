import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents, SessionState } from "../core/events.ts";
import type { System } from "../core/System.ts";
import type { ActiveEnemy } from "../enemies/EnemySystem.ts";
import type { LevelScene } from "../levels/types.ts";
import type { AudioBuses, PlayOptions } from "./AudioEngine.ts";
import { HUP_ACCENT } from "./voices/acrobat.ts";

/** The music player, as the director uses it. */
export interface MusicLike {
  play(track: "menu" | "garden" | null, fade?: number): void;
  setIntensity(level: 0 | 1 | 2): void;
  playStinger(name: "victory" | "defeat"): number;
  setMuffled(muffled: boolean): void;
  dispose(): void;
}

/** The garden ambience, as the director uses it. */
export interface AmbienceLike {
  start(fade?: number): void;
  stop(fade?: number): void;
  setLiveliness(amount: number): void;
  setMuffled(muffled: boolean): void;
  dispose(): void;
}

/** The parts of the audio engine the director needs. */
export interface SoundOut {
  playNamed(name: string, options?: PlayOptions): boolean;
  onReady(listener: (buses: AudioBuses) => void): () => void;
}

/** How each zombie sounds. Species without an entry use the Wanderer's. */
export interface ZombieVoice {
  /** Mumbling while walking and eating. */
  idle: string;
  /** Once enraged (species with a rage). */
  rage?: string;
  step: string;
  stepVolume: number;
  stomp?: string;
  death: string;
  /** Pitch of the "ow!" when thorns prick it. */
  ouch: number;
  /** The big moment when it snaps. */
  scream?: string;
  /** Leapers: the call as it jumps, the crash-landing, the grunt, and the flourish once back on its feet. */
  leap?: { call: string; crash: string; grunt: string; flourish: string };
}

export const ZOMBIE_VOICES: Readonly<Record<string, ZombieVoice>> = {
  wanderer: { idle: "wandererGroan", step: "wandererStep", stepVolume: 0.32, death: "zombieDeath", ouch: 0.8 },
  diva: {
    idle: "divaVoice",
    rage: "divaRage",
    step: "divaStep",
    stepVolume: 0.42,
    stomp: "divaStomp",
    death: "divaDeath",
    ouch: 1.35,
    scream: "divaScream",
  },
  acrobat: {
    idle: "acrobatVoice",
    step: "acrobatStep",
    stepVolume: 0.36,
    death: "acrobatDeath",
    ouch: 0.95,
    leap: { call: "acrobatHup", crash: "acrobatCrash", grunt: "acrobatOof", flourish: "acrobatTaDa" },
  },
};

/** How lively the birds are at each time of day. */
const BIRDS: Record<LevelScene, number> = { morning: 1, noon: 0.8, party: 0.85, sunset: 0.55, dusk: 0.3, night: 0.12, circus: 0.7 };

export interface GameAudioOptions {
  sound: SoundOut;
  events: EventBus<GameEvents>;
  /** Zombies on the lawn, for voices. */
  enemies: () => readonly ActiveEnemy[];
  isActive: (enemy: ActiveEnemy) => boolean;
  /** The current level's scenery (for the birds), or null on the menu. */
  scene: () => LevelScene | null;
  /** Builds the music player and the ambience once sound can start. */
  createMusic?: (buses: AudioBuses) => MusicLike;
  createAmbience?: (buses: AudioBuses) => AmbienceLike;
  random?: () => number;
}

/** Steps are thinned out when this many zombies are walking at once. */
const STEP_CROWD = 5;

/** A devouring plant's tummy stays quiet this long after a swallow (the chewing and the "mmm" come first)... */
const GURGLE_AFTER = 3.2;
/** ...and in the last moments before its burp. */
const GURGLE_BEFORE_BURP = 1.2;
/** Seconds between two gurgles (across every digesting plant: never two at once). */
const GURGLE_GAP = [3.5, 7.5] as const;

/** Stereo position for a point on the lawn. */
const panFor = (x: number): number => Math.max(-0.8, Math.min(0.8, x / 12));

/** A devouring plant digesting: seconds left, seconds since the swallow, and where it stands. */
interface Digestion {
  left: number;
  since: number;
  readonly row: number;
  readonly x: number;
}

/** A sound waiting on the battle clock (pauses with the game; dropped if its zombie is gone). */
interface Later {
  wait: number;
  readonly name: string;
  readonly options: PlayOptions;
  readonly enemyId: number;
}

/**
 * The game's sound director. Gameplay systems only emit events; this turns
 * them into sound:
 * - each zombie species has its own voice, footsteps (thinned out in a
 *   crowd), "ow!" and defeat sound, and a mumble now and then (one zombie at
 *   a time, never a chorus);
 * - the Diva's scream when her wig flies, the wig landing, her stomps;
 * - thorns pricking, the balsam's fuse and burst, sticky shots and splats,
 *   the shovel;
 * - the Maple Cyclone's whirring seeds (thrown, slicing, turning, caught),
 *   the Devouring Pitcher (lunge, gulp, chewing, "mmm", the odd stomach
 *   gurgle while it digests, the burp), the Shy Mimosa (leaves folding,
 *   shield shimmer, shockwave, bites bouncing off, one "whoa!" per shove);
 * - the Acrobat's leap: "hup!" and a spring, a crash and an "oof!", then a
 *   proud "ta-da!" once he is back on his feet (if he still is);
 * - the soundtrack: the menu theme, the garden theme while playing (more
 *   urgent layers for big and final waves, back to calm once they are dealt
 *   with), muffled while paused, a victory or defeat piece from the
 *   deciding moment on; and
 *   the garden ambience (wind and birds, fewer birds at dusk).
 */
export class GameAudio implements System {
  private readonly o: GameAudioOptions;
  private readonly random: () => number;
  private music: MusicLike | null = null;
  private ambience: AmbienceLike | null = null;
  private state: SessionState = "menu";
  private intensity: 0 | 1 | 2 = 0;
  private bigWaveLive = false;
  private voiceClock = 3;
  /** Devouring plants digesting, by plant id. */
  private readonly digesting = new Map<number, Digestion>();
  private gurgleClock = 0;
  /** A shoved zombie already said "whoa!" for this shockwave. */
  private whoaHeard = false;
  private readonly later: Later[] = [];
  private readonly unsubscribe: (() => void)[] = [];
  /** Sounds requested, by name (tests and diagnostics). */
  readonly requested = new Map<string, number>();

  constructor(options: GameAudioOptions) {
    this.o = options;
    this.random = options.random ?? Math.random;
    const on = <K extends keyof GameEvents>(type: K, fn: (data: GameEvents[K]) => void) => this.unsubscribe.push(options.events.on(type, fn));
    const voice = (speciesId: string) => ZOMBIE_VOICES[speciesId] ?? ZOMBIE_VOICES.wanderer!;
    const pan = panFor;
    const find = (id: number) => this.o.enemies().find((e) => e.id === id);

    // --- Zombies --------------------------------------------------------------
    on("enemy:spawned", ({ speciesId }) => {
      if (this.random() < 0.4) this.play(voice(speciesId).idle, { volume: 0.5, delay: 0.7, pan: 0.6 });
    });
    on("enemy:step", ({ speciesId, x, stomp }) => {
      const v = voice(speciesId);
      if (stomp) {
        this.play(v.stomp ?? v.step, { pan: pan(x), volume: 1 });
        return;
      }
      const walking = this.walkingCount();
      if (walking > STEP_CROWD && this.random() > STEP_CROWD / walking) return;
      this.play(v.step, { pan: pan(x), volume: v.stepVolume * (0.85 + this.random() * 0.3) });
    });
    on("enemy:died", ({ id, speciesId, cause }) => {
      const enemy = find(id);
      // Swallowed whole: no defeat groan, just a muffled "mmph!" from inside the pitcher.
      if (cause === "swallowed") this.play("zombieMmph", { pan: enemy ? pan(enemy.x) : 0, pitch: voice(speciesId).ouch, volume: 0.8 });
      else this.play(voice(speciesId).death, { pan: enemy ? pan(enemy.x) : 0 });
    });
    on("enemy:enraged", ({ speciesId, x }) => {
      const v = voice(speciesId);
      if (v.scream) this.play(v.scream, { pan: pan(x), volume: 1 });
    });
    // Lost things land on the lawn: the wig with a fluffy flump, anything else a softer, lower one.
    on("enemy:dropped", ({ item, x }) => {
      if (item === "wig") this.play("wigLand", { pan: pan(x), volume: 0.95 });
      else this.play("wigLand", { pan: pan(x), volume: 0.55, pitch: 0.7 });
    });
    // Leapers: the call lands its "HUP!" on the take-off, with a spring.
    on("enemy:vaulted", ({ id, speciesId, x }) => {
      const takeoff = Math.max(0, Math.min(1, find(id)?.leap?.takeoff ?? 0.3));
      const leap = voice(speciesId).leap;
      if (leap) this.play(leap.call, { pan: pan(x), delay: Math.max(0, takeoff - HUP_ACCENT), volume: 0.95 });
      this.play("springBoing", { pan: pan(x), delay: takeoff, volume: 0.75 });
    });
    // The crash-landing, "oof!", and once back on his feet (if still standing) the "ta-da!".
    on("enemy:landed", ({ id, speciesId, x }) => {
      const leap = voice(speciesId).leap;
      this.play(leap?.crash ?? "acrobatCrash", { pan: pan(x), volume: 0.9 });
      if (!leap) return;
      this.play(leap.grunt, { pan: pan(x), delay: 0.04, volume: 0.9 });
      const recover = find(id)?.leap?.recover;
      const wait = recover === undefined ? 1.3 : Math.max(0.9, Math.min(2.2, recover - 0.15));
      this.later.push({ wait, name: leap.flourish, options: { pan: pan(x), volume: 0.9 }, enemyId: id });
    });
    // A shockwave shoves several at once: only one of them says "whoa!".
    on("enemy:pushed", ({ speciesId, x }) => {
      if (this.whoaHeard) return;
      this.whoaHeard = true;
      this.play("zombieWhoa", { pan: pan(x), pitch: voice(speciesId).ouch, delay: 0.06, volume: 0.7 });
    });

    // --- Plants ---------------------------------------------------------------
    on("plant:reflected", ({ enemySpeciesId, x }) => {
      this.play("thornPrick", { pan: pan(x), volume: 0.8 });
      this.play("zombieOuch", { pan: pan(x), pitch: voice(enemySpeciesId).ouch, delay: 0.04, volume: 0.75 });
    });
    on("plant:ignited", ({ x }) => this.play("balsamFuse", { pan: pan(x), volume: 0.9 }));
    on("plant:burst", ({ x }) => this.play("balsamBurst", { pan: pan(x) * 0.6, volume: 1 }));
    // Seeds go "shoot" in the combat system; the other shots sound here.
    on("plant:attack", ({ kind, x }) => {
      if (kind === "dew") this.play("dewShoot", { pan: pan(x), volume: 0.8 });
      else if (kind === "samara") this.play("samaraThrow", { pan: pan(x), volume: 0.8 });
    });
    on("projectile:hit", ({ kind, x, killed }) => {
      if (kind === "dew") this.play("dewSplat", { pan: pan(x), volume: 0.85 });
      else if (kind === "samara") this.play("samaraHit", { pan: pan(x), volume: killed ? 1 : 0.85 });
    });
    on("projectile:turned", ({ kind, x }) => {
      if (kind === "samara") this.play("samaraTurn", { pan: pan(x), volume: 0.7 });
    });
    on("projectile:returned", ({ kind, x, caught }) => {
      if (kind !== "samara") return;
      if (caught) this.play("samaraCatch", { pan: pan(x), volume: 0.85 });
      else this.play("samaraDrop", { pan: pan(x), volume: 0.7 });
    });
    // The Devouring Pitcher: lunge; gulp, chew, "mmm"; gurgles while it digests (see `update`); the burp.
    on("plant:lunged", ({ x }) => this.play("pitcherLunge", { pan: pan(x), volume: 0.9 }));
    on("plant:devoured", ({ plantId, row, x, digest }) => {
      this.play("pitcherGulp", { pan: pan(x) });
      this.play("pitcherChew", { pan: pan(x), delay: 0.95, volume: 0.8 });
      this.play("pitcherMmm", { pan: pan(x), delay: 1.95, volume: 0.75 });
      this.digesting.set(plantId, { left: Math.max(0, digest), since: 0, row, x });
    });
    on("plant:burped", ({ plantId, x }) => {
      this.digesting.delete(plantId);
      this.play("pitcherBurp", { pan: pan(x) });
      this.play("pitcherPardon", { pan: pan(x), delay: 1.3, volume: 0.8 });
    });
    on("plant:died", ({ tile }) => this.stopDigesting(tile.row, tile.center.x));
    // The Shy Mimosa: leaves fold, the shockwave goes out, the shield shimmers up.
    on("plant:sheltered", ({ x }) => {
      this.whoaHeard = false;
      this.play("mimosaFold", { pan: pan(x), volume: 0.9 });
      this.play("shockWhumf", { pan: pan(x) * 0.6, delay: 0.03, volume: 0.9 });
      this.play("shieldShimmer", { pan: pan(x), delay: 0.1, volume: 0.8 });
    });
    on("plant:blocked", ({ x }) => this.play("shieldBlock", { pan: pan(x), volume: 0.85 }));
    on("plant:uprooted", ({ tile }) => {
      this.stopDigesting(tile.row, tile.center.x);
      this.play("shovelDig", { pan: pan(tile.center.x) });
    });
    on("shovel:armed", ({ armed }) => {
      if (armed) this.play("shovelPick", { volume: 0.8 });
    });

    // --- Soundtrack -----------------------------------------------------------
    on("session:state", ({ state }) => this.onState(state));
    on("level:started", () => {
      this.hush();
      this.intensity = 0;
      this.bigWaveLive = false;
      this.voiceClock = 4;
      this.music?.setIntensity(0);
      this.music?.play("garden", 1.4);
      this.ambience?.setLiveliness(this.birds());
    });
    on("wave:incoming", ({ big, final }) => {
      if (!big) return;
      this.bigWaveLive = true;
      this.setIntensity(final ? 2 : 1);
    });
    on("wave:started", ({ big, final }) => {
      if (big) {
        this.bigWaveLive = true;
        this.setIntensity(final ? 2 : 1);
      } else if (!this.bigWaveLive) {
        this.setIntensity(0);
      }
    });
    // The deciding moment: the loop gives way to a victory or defeat piece, which plays on under the result screen.
    on("level:ending", ({ result }) => {
      this.hush();
      this.music?.play(null, 0.4);
      this.music?.playStinger(result === "won" ? "victory" : "defeat");
    });

    this.unsubscribe.push(
      options.sound.onReady((buses) => {
        this.music = options.createMusic?.(buses) ?? null;
        this.ambience = options.createAmbience?.(buses) ?? null;
        this.ambience?.start(2.5);
        this.onState(this.state, true);
      }),
    );
  }

  /** The music player, once sound has started. */
  get musicPlayer(): MusicLike | null {
    return this.music;
  }

  get currentIntensity(): 0 | 1 | 2 {
    return this.intensity;
  }

  private play(name: string, options: PlayOptions = {}): void {
    this.requested.set(name, (this.requested.get(name) ?? 0) + 1);
    this.o.sound.playNamed(name, options);
  }

  /** Digesting plants and pending flourishes are forgotten (a level ended or restarted, or back to the menu). */
  private hush(): void {
    this.digesting.clear();
    this.later.length = 0;
    this.gurgleClock = 0;
    this.whoaHeard = false;
  }

  /** The plant on this tile is gone (eaten or dug up): its tummy falls silent. */
  private stopDigesting(row: number, x: number): void {
    for (const [id, d] of this.digesting) if (d.row === row && Math.abs(d.x - x) < 0.05) this.digesting.delete(id);
  }

  /** Now and then one digesting plant's tummy gurgles (never two at once). */
  private gurgle(dt: number): void {
    if (this.digesting.size === 0) return;
    const ready: Digestion[] = [];
    for (const [id, d] of this.digesting) {
      d.left -= dt;
      d.since += dt;
      if (d.left <= 0) this.digesting.delete(id);
      else if (d.since >= GURGLE_AFTER && d.left >= GURGLE_BEFORE_BURP) ready.push(d);
    }
    this.gurgleClock -= dt;
    if (this.gurgleClock > 0 || ready.length === 0) return;
    const who = ready[Math.floor(this.random() * ready.length) % ready.length]!;
    this.play("pitcherGurgle", { pan: panFor(who.x), volume: 0.5 + this.random() * 0.25 });
    this.gurgleClock = GURGLE_GAP[0] + this.random() * (GURGLE_GAP[1] - GURGLE_GAP[0]);
  }

  /** Sounds waiting on the battle clock: played when due, if their zombie is still on its feet. */
  private playLater(dt: number): void {
    for (let i = this.later.length - 1; i >= 0; i--) {
      const l = this.later[i]!;
      l.wait -= dt;
      if (l.wait > 0) continue;
      this.later.splice(i, 1);
      const enemy = this.o.enemies().find((e) => e.id === l.enemyId);
      if (enemy && this.o.isActive(enemy)) this.play(l.name, { ...l.options, pan: panFor(enemy.x) });
    }
  }

  private birds(): number {
    const scene = this.o.scene();
    return scene ? BIRDS[scene] : 0.7;
  }

  private setIntensity(level: 0 | 1 | 2): void {
    if (level === this.intensity) return;
    this.intensity = level;
    this.music?.setIntensity(level);
  }

  private onState(state: SessionState, fresh = false): void {
    const before = this.state;
    this.state = state;
    const paused = state === "paused";
    this.music?.setMuffled(paused);
    this.ambience?.setMuffled(paused);
    if (state === "menu") {
      this.hush();
      this.setIntensity(0);
      this.bigWaveLive = false;
      this.music?.play("menu", fresh ? 2 : 1.2);
      this.ambience?.setLiveliness(0.7);
    } else if (state === "playing" && fresh) {
      this.music?.play("garden", 2);
      this.music?.setIntensity(this.intensity);
      this.ambience?.setLiveliness(this.birds());
    }
    if (before === "paused" && state === "playing") this.voiceClock = Math.max(this.voiceClock, 1.5);
  }

  private walkingCount(): number {
    let n = 0;
    for (const e of this.o.enemies()) if (this.o.isActive(e) && e.model.stride > 0.3) n++;
    return n;
  }

  /** Called every frame while the battle runs (inside the battle's pausable group). */
  update(dt: number): void {
    this.whoaHeard = false;
    this.playLater(dt);
    this.gurgle(dt);
    // A big wave is over once the lawn is clear again: the music calms down.
    if (this.bigWaveLive && this.intensity > 0) {
      let alive = 0;
      for (const e of this.o.enemies()) if (this.o.isActive(e)) alive++;
      if (alive === 0) {
        this.bigWaveLive = false;
        this.setIntensity(0);
      }
    }
    // Now and then one zombie mumbles, groans or (if furious) huffs.
    this.voiceClock -= dt;
    if (this.voiceClock > 0) return;
    // Not while flying through the air or caught in a pitcher's jaws.
    const live = this.o.enemies().filter((e) => this.o.isActive(e) && e.model.targetable && !e.leap && !e.held);
    const crowd = live.length;
    this.voiceClock = crowd === 0 ? 2 : Math.max(1.6, (2.4 + this.random() * 3.6) / Math.sqrt(Math.min(crowd, 6) / 1.5));
    if (crowd === 0) return;
    const who = live[Math.floor(this.random() * crowd) % crowd]!;
    const v = ZOMBIE_VOICES[who.species.id] ?? ZOMBIE_VOICES.wanderer!;
    const name = who.model.enraged && v.rage ? v.rage : v.idle;
    // Further away (to the right) is a little quieter.
    const distance = Math.max(0, Math.min(1, (who.x + 9) / 20));
    this.play(name, { pan: Math.max(-0.8, Math.min(0.8, who.x / 12)), volume: 0.75 - distance * 0.25 });
  }

  dispose(): void {
    for (const off of this.unsubscribe) off();
    this.music?.dispose();
    this.ambience?.dispose();
  }
}
