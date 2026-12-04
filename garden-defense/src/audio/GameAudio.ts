import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents, SessionState } from "../core/events.ts";
import type { System } from "../core/System.ts";
import type { ActiveEnemy } from "../enemies/EnemySystem.ts";
import type { LevelScene } from "../levels/types.ts";
import type { AudioBuses, PlayOptions } from "./AudioEngine.ts";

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
};

/** How lively the birds are at each time of day. */
const BIRDS: Record<LevelScene, number> = { morning: 1, noon: 0.8, party: 0.85, sunset: 0.55, dusk: 0.3 };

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

/**
 * The game's sound director. Gameplay systems only emit events; this turns
 * them into sound:
 * - each zombie species has its own voice, footsteps (thinned out in a
 *   crowd), "ow!" and defeat sound, and a mumble now and then (one zombie at
 *   a time, never a chorus);
 * - the Diva's scream when her wig flies, the wig landing, her stomps;
 * - thorns pricking, the balsam's fuse and burst, sticky shots and splats,
 *   the shovel;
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
  private readonly unsubscribe: (() => void)[] = [];
  /** Sounds requested, by name (tests and diagnostics). */
  readonly requested = new Map<string, number>();

  constructor(options: GameAudioOptions) {
    this.o = options;
    this.random = options.random ?? Math.random;
    const on = <K extends keyof GameEvents>(type: K, fn: (data: GameEvents[K]) => void) => this.unsubscribe.push(options.events.on(type, fn));
    const voice = (speciesId: string) => ZOMBIE_VOICES[speciesId] ?? ZOMBIE_VOICES.wanderer!;
    const pan = (x: number) => Math.max(-0.8, Math.min(0.8, x / 12));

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
    on("enemy:died", ({ id, speciesId }) => {
      const enemy = this.o.enemies().find((e) => e.id === id);
      this.play(voice(speciesId).death, { pan: enemy ? pan(enemy.x) : 0 });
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

    // --- Plants ---------------------------------------------------------------
    on("plant:reflected", ({ enemySpeciesId, x }) => {
      this.play("thornPrick", { pan: pan(x), volume: 0.8 });
      this.play("zombieOuch", { pan: pan(x), pitch: voice(enemySpeciesId).ouch, delay: 0.04, volume: 0.75 });
    });
    on("plant:ignited", ({ x }) => this.play("balsamFuse", { pan: pan(x), volume: 0.9 }));
    on("plant:burst", ({ x }) => this.play("balsamBurst", { pan: pan(x) * 0.6, volume: 1 }));
    on("plant:attack", ({ kind, x }) => {
      if (kind === "dew") this.play("dewShoot", { pan: pan(x), volume: 0.8 });
    });
    on("projectile:hit", ({ kind, x }) => {
      if (kind === "dew") this.play("dewSplat", { pan: pan(x), volume: 0.85 });
    });
    on("plant:uprooted", ({ tile }) => this.play("shovelDig", { pan: pan(tile.center.x) }));
    on("shovel:armed", ({ armed }) => {
      if (armed) this.play("shovelPick", { volume: 0.8 });
    });

    // --- Soundtrack -----------------------------------------------------------
    on("session:state", ({ state }) => this.onState(state));
    on("level:started", () => {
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
    const live = this.o.enemies().filter((e) => this.o.isActive(e) && e.model.targetable);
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
