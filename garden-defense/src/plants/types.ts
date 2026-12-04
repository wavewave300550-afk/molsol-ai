import type { Box3, Group, Vector3 } from "three";

/** Moods drive eyes and posture. Species decide what each looks like. */
export type PlantMood = "idle" | "happy" | "focused" | "surprised" | "hurt";

/**
 * A live, animated plant. Models are built facing +X (the enemy side) with
 * their base at the origin; the plant system positions and rotates `root`.
 * Models are plain three.js (no DOM), so they can be unit tested in Node.
 */
export interface PlantModel {
  readonly root: Group;
  /** Advance animation. `elapsed` is game time in seconds. */
  update(dt: number, elapsed: number): void;
  /** Play the "just planted" sequence from an empty tile. */
  playPlanting(): void;
  /** React to being tapped. */
  poke(): void;
  setMood(mood: PlantMood, seconds?: number): void;
  /** Point the eyes at a direction in the model's own space. */
  lookAt(direction: Vector3): void;
  /** Jump to a finished, resting pose (portraits, tests). */
  settle(): void;
  /** 0 disables idle motion (reduced-motion preference), 1 is full. */
  motion: number;
  /** True while a big motion plays (growth, a poke wobble), so shadows should refresh every frame. */
  readonly isAnimating: boolean;
  /**
   * Where projectiles leave the plant: world position and direction.
   * Returns false if the plant has no muzzle.
   */
  getMuzzle(position: Vector3, direction: Vector3): boolean;

  // --- Combat -------------------------------------------------------------------
  /** Fully grown and able to fight (not still sprouting, not defeated). */
  readonly ready: boolean;
  /** An enemy is in range (world position) or the lane is clear (null): focus or relax. */
  setAlert(target: Vector3 | null): void;
  /** Starts the firing animation. Returns seconds until the projectile should leave. */
  attack(): number;
  /** Flinch from being bitten or hit. */
  hurt(): void;
  /** Current health (1 full, 0 none); drives progressive wilting. Never shown as a number. */
  setHealth(fraction: number): void;
  /** Plays the defeat animation; `finished` turns true when it is over. */
  die(): void;

  // --- Energy production (plants with `production`) -----------------------------
  /** Energy building up before a release, 0 (none) → 1 (about to release): glow, swell, anticipation. */
  setEnergy(fraction: number): void;
  /** Starts the release animation. Returns seconds until the energy should emerge. */
  produce(): number;
  /** Where released energy emerges (world position). Returns false if the plant has no such point. */
  getProduceOrigin(position: Vector3): boolean;
  readonly dying: boolean;
  readonly finished: boolean;

  // --- Single-use plants (`burst`) ---------------------------------------------
  /** Lights the fuse: the plant swells up, ready to burst. Returns seconds until it should go off. */
  ignite(): number;
  /** True from `ignite()` until the burst. */
  readonly igniting: boolean;
  /** The burst itself: the plant is spent, flies apart, and `finished` turns true shortly after. */
  detonate(): void;
  /** True once `detonate()` has been called. */
  readonly spent: boolean;
  /** Where a burst comes from (world position). Returns false if the plant never bursts. */
  getBurstOrigin(position: Vector3): boolean;

  // --- Thorny plants (`reflect`) --------------------------------------------------
  /** The spines pricked something that bit the plant: bristle and flash. */
  prick(): void;

  // --- Boomerang shooters (`attack.boomerang`) -------------------------------------
  /** One of its own boomerang shots came back to it: catch it (a hand-off flourish). */
  catchShot(): void;

  // --- Devourers (`devour`) ---------------------------------------------------------
  /**
   * Lunges at a zombie (world position) to swallow it whole. Returns seconds
   * until its mouth is over the zombie; the game then pulls the zombie in over
   * `SWALLOW_PULL` seconds (it flies into `getMouth()`, shrinking), after
   * which the plant should snap shut and start chewing.
   */
  devour(target: Vector3): number;
  /** Digestion left, 1 (just swallowed) → 0 (done): a swollen, gurgling, drowsy plant that can't fight back. */
  setDigestion(remaining: number): void;
  /** Digestion is over: a big burp. Returns seconds until it is ready to swallow again. */
  burp(): number;
  /** Where swallowed zombies disappear to (world position). Returns false if the plant has no mouth. */
  getMouth(position: Vector3): boolean;

  // --- Shy plants (`shield`) --------------------------------------------------------
  /**
   * Bitten: it folds up behind a protective shield and sends out a shockwave.
   * The shield lasts `shield` seconds; then the leaves reopen slowly over
   * `recover` seconds (fully open = ready to do it again).
   */
  shelter(shield: number, recover: number): void;
  /** A bite bounced off the shield. */
  shieldHit(): void;
  dispose(): void;
}

/** Combat numbers for a species. Health and damage are internal: never displayed. */
export interface PlantCombatStats {
  readonly maxHealth: number;
  /**
   * How far in front of its tile centre (world X, after `fieldScale`) the
   * plant's frontmost part is: enemies stand their own reach beyond this to
   * eat it, so their bites land on the plant whatever its shape.
   */
  readonly front: number;
  /** Ranged attack down the plant's lane (omit for plants that don't shoot). */
  readonly attack?: {
    readonly damage: number;
    /** Seconds between shots. */
    readonly interval: number;
    /** World units per second. */
    readonly projectileSpeed: number;
    /** What the shot looks like (default `"seed"`). */
    readonly projectile?: ProjectileKind;
    /** A sticky shot that slows what it hits (see `SlowEffect`). */
    readonly slow?: SlowEffect;
    /**
     * A boomerang shot: it pierces every enemy in its lane on the way out,
     * turns, and hits each of them again on the way back to the plant.
     */
    readonly boomerang?: BoomerangStats;
  };
  /** Thorns: damage dealt back to an enemy each time it bites this plant. */
  readonly reflect?: number;
  /**
   * Single-use burst: once grown, the plant lights its fuse when an enemy
   * comes close, then bursts, damaging every enemy in the 3×3 tiles around it.
   */
  readonly burst?: BurstStats;
  /**
   * Swallows one small zombie (`EnemySpecies.swallowable`) that comes close,
   * then has to digest it, defenceless, before it can swallow again.
   */
  readonly devour?: DevourStats;
  /**
   * When bitten, folds up behind a shield for a moment and pushes nearby
   * zombies back with a shockwave, then needs time to recover.
   */
  readonly shield?: ShieldStats;
}

/** How a shot looks in flight and when it lands. */
export type ProjectileKind = "seed" | "dew" | "samara";

export interface BoomerangStats {
  /** How far ahead of the plant's tile centre (world X) the shot flies before turning back; also the plant's range. */
  readonly range: number;
}

export interface DevourStats {
  /** A swallowable zombie whose front is this far ahead of the plant's tile centre (world X), or closer, gets swallowed. */
  readonly range: number;
  /** Seconds of digestion after a swallow (it can't swallow again, or fight back, meanwhile). */
  readonly digest: number;
}

export interface ShieldStats {
  /** Seconds the shield blocks every bite. */
  readonly duration: number;
  /** Seconds from folding up until it can do it again (includes the shield time). */
  readonly recharge: number;
  /** How far the shockwave shoves zombies back (world X). */
  readonly push: number;
  /** The shockwave reaches zombies whose front is this far ahead of the tile centre (world X), or closer. */
  readonly reach: number;
  /** Rows above and below it also reached (0 = its own row only). */
  readonly rows: number;
  /** Seconds a shoved zombie staggers before walking again. */
  readonly stun: number;
}

/** Seconds a swallowed zombie takes to fly into the devourer's mouth. */
export const SWALLOW_PULL = 0.4;

/**
 * Sticky slowing. Hits never stack: another hit while an enemy is already
 * slowed only tops its time back up to `duration`.
 */
export interface SlowEffect {
  /** Walking speed multiplier while slowed (0.5 = half speed). */
  readonly speed: number;
  /** Multiplier on the time between bites while slowed (1.6 = bites 60% further apart). */
  readonly biteInterval: number;
  /** Seconds a hit keeps it slowed. */
  readonly duration: number;
}

export interface BurstStats {
  /** Damage to every enemy caught in the burst. */
  readonly damage: number;
  /** Seconds from lighting the fuse to the burst (the pods swell meanwhile). */
  readonly fuse: number;
  /** An enemy in the plant's own row this far ahead of its tile centre (world X) or closer lights the fuse. */
  readonly trigger: number;
  /** Rows above and below, and columns either side, that the burst reaches (1 = 3×3 tiles). */
  readonly radius: number;
}

export type { PortraitFraming } from "../render/portrait.ts";
import type { PortraitFraming } from "../render/portrait.ts";

/** Static description of a plant species: name, card art, how to build it. */
export interface PlantSpecies {
  readonly id: string;
  readonly name: string;
  /** One line for the seed card tooltip / screen readers. */
  readonly blurb: string;
  createModel(): PlantModel;
  /** Size multiplier on the lawn (models are authored for close-ups at 1). */
  readonly fieldScale?: number;
  /** Model-space boxes used to pick the plant with a pointer. */
  readonly hitVolumes: readonly Box3[];
  readonly portrait: PortraitFraming;
  readonly combat: PlantCombatStats;
  /** What the seed costs and how long its card takes to regrow after planting. */
  readonly seed: PlantSeedStats;
  /** Plants that make Bloom Energy (omit for plants that don't). */
  readonly production?: PlantProductionStats;
}

/** Energy a plant makes by itself, released as a collectible Bloom bud. */
export interface PlantProductionStats {
  /** Bloom Energy in each released bud. */
  readonly amount: number;
  /** Seconds between releases (the first comes one interval after the plant is fully grown). */
  readonly interval: number;
  /** Seconds of visible build-up (glowing brighter) before each release. */
  readonly charge: number;
}

/** Shop numbers for a species' seed card. */
export interface PlantSeedStats {
  /** Bloom Energy spent when the plant is successfully placed. */
  readonly cost: number;
  /** Seconds before the same seed can be planted again. */
  readonly cooldown: number;
}

export type PlantRejection = "occupied" | "not-plantable" | "unknown-species" | "off-grid";
