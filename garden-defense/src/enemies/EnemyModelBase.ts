import { Group, type Vector3 } from "three";
import { Spring } from "../utils/easing.ts";
import { damp } from "../utils/math.ts";
import type { EnemyModel, EnemyPhase } from "./types.ts";

/** Everything a species needs to pose its rig for one frame. */
export interface EnemyFrame {
  dt: number;
  /** Game time plus a per-enemy offset, so a crowd never moves in lockstep. */
  time: number;
  /** Gait phase in radians, advanced by distance walked (not time). */
  gait: number;
  /** 0 standing → 1 full walk; blends idle and walk poses. */
  walk: number;
  /** 1 while clawing out of (or sinking into) the ground; arms reach up. */
  emerge: number;
  phase: EnemyPhase;
  motion: number;
  /** 0 walking → 1 standing and eating; blends the feeding stance. */
  eat: number;
  /** Seconds into the current bite, or -1 between bites. */
  biteTime: number;
  /** Flinch spring after a hit (positive = knocked back). */
  flinch: number;
  /** 1 at the instant of a hit, fading quickly: drives the flash. */
  hitFlash: number;
  /** Smoothed damage, 0 fresh → 1 nearly defeated: slump, tatters, fading colour. */
  wear: number;
  /** Defeat animation progress 0..1 (0 unless dying). */
  death: number;
}

/**
 * Shared lifecycle for enemy characters:
 * - rising: the body climbs out of the ground with a wobble (feet hidden by
 *   the lawn), arms reaching up;
 * - walking: walk weight eases in, so the first steps blend out of the pose;
 *   when told to eat, it eases into a feeding stance and bites on request;
 * - sinking: the body sinks away, arms flailing, then the enemy is gone;
 * - dying: a defeat animation, then gone.
 * Species subclass it and implement `pose()`.
 */
export abstract class EnemyModelBase implements EnemyModel {
  readonly root = new Group();
  /** Offset group for rising and sinking; species add their rig here. */
  protected readonly body = new Group();
  motion = 1;
  onDefeatLanded: ((at: Vector3) => void) | null = null;
  /** World units of stride per full gait cycle (two steps). */
  protected strideLength = 1.2;
  protected riseDuration = 1.6;
  protected sinkDuration = 1.2;
  /** Seconds from the start of a bite until the jaws close. */
  protected biteImpact = 0.32;
  /** Length of one bite animation, in seconds. */
  protected biteDuration = 0.95;
  protected deathDuration = 2.2;
  /** How deep the model starts below the surface when rising. */
  protected buryDepth = 3;
  private currentPhase: EnemyPhase = "walking";
  private phaseTime = 0;
  private walkWeight = 1;
  private emergeWeight = 0;
  private eating = false;
  private eatWeight = 0;
  private biteTime = -1;
  private readonly flinchSpring = new Spring(110, 7.5);
  private flash = 0;
  private healthValue = 1;
  private wearLevel = 0;
  private readonly offset = Math.random() * 100;

  constructor() {
    this.root.add(this.body);
  }

  get phase(): EnemyPhase {
    return this.currentPhase;
  }

  get stride(): number {
    if (this.currentPhase === "walking") return this.walkWeight;
    if (this.currentPhase === "sinking") return this.walkWeight * Math.max(0, 1 - this.phaseTime / (this.sinkDuration * 0.7));
    return 0;
  }

  get targetable(): boolean {
    if (this.currentPhase === "walking") return true;
    // Once it is mostly out of the ground it can be shot.
    return this.currentPhase === "rising" && this.phaseTime > this.riseDuration * 0.55;
  }

  /** Current health fraction (1 full). */
  protected get health(): number {
    return this.healthValue;
  }

  rise(): void {
    this.currentPhase = "rising";
    this.phaseTime = 0;
    this.walkWeight = 0;
    this.emergeWeight = 1;
    this.body.position.y = -this.buryDepth;
  }

  sink(): void {
    if (this.currentPhase === "sinking" || this.currentPhase === "gone" || this.currentPhase === "dying") return;
    this.currentPhase = "sinking";
    this.phaseTime = 0;
    this.eating = false;
  }

  setEating(eating: boolean): void {
    this.eating = eating && this.currentPhase !== "dying";
  }

  bite(): number {
    if (this.currentPhase === "dying" || this.currentPhase === "gone") return 0;
    this.biteTime = 0;
    this.onBite();
    return this.biteImpact;
  }

  hit(): void {
    if (this.currentPhase === "dying" || this.currentPhase === "gone") return;
    this.flinchSpring.impulse(6 + Math.random() * 2);
    this.flash = 1;
    this.onHit();
  }

  setHealth(fraction: number): void {
    const before = this.healthValue;
    this.healthValue = Math.max(0, Math.min(1, fraction));
    if (this.healthValue !== before) this.onHealthChanged(this.healthValue, before);
  }

  die(): void {
    if (this.currentPhase === "dying" || this.currentPhase === "gone") return;
    this.currentPhase = "dying";
    this.phaseTime = 0;
    this.eating = false;
    this.biteTime = -1;
    this.body.position.y = 0;
    this.onDie();
  }

  update(dt: number, elapsed: number, distance: number): void {
    this.phaseTime += dt;
    if (this.currentPhase === "rising") {
      const p = Math.min(1, this.phaseTime / this.riseDuration);
      // Climb with a little overshoot and settle.
      const lift = 1 - Math.pow(1 - p, 3) + Math.sin(p * Math.PI) * 0.06;
      this.body.position.y = -this.buryDepth * (1 - lift);
      this.emergeWeight = damp(this.emergeWeight, p < 0.75 ? 1 : 0, 6, dt);
      if (p >= 1) {
        this.currentPhase = "walking";
        this.phaseTime = 0;
        this.body.position.y = 0;
      }
    } else if (this.currentPhase === "walking") {
      // Plant the feet quickly to eat; get going again a little more slowly.
      this.walkWeight = damp(this.walkWeight, this.eating ? 0 : 1, this.eating ? 7 : 3.2, dt);
      this.emergeWeight = damp(this.emergeWeight, 0, 5, dt);
      this.body.position.y = 0;
    } else if (this.currentPhase === "sinking") {
      const p = Math.min(1, this.phaseTime / this.sinkDuration);
      this.body.position.y = -this.buryDepth * p * p * p;
      this.emergeWeight = damp(this.emergeWeight, 1, 6, dt);
      this.walkWeight = damp(this.walkWeight, 0.3, 3, dt);
      if (p >= 1) this.currentPhase = "gone";
    } else if (this.currentPhase === "dying") {
      this.walkWeight = damp(this.walkWeight, 0, 8, dt);
      this.emergeWeight = damp(this.emergeWeight, 0, 8, dt);
      if (this.phaseTime >= this.deathDuration) this.currentPhase = "gone";
    }
    this.eatWeight = damp(this.eatWeight, this.eating && this.currentPhase === "walking" ? 1 : 0, this.eating ? 6 : 4, dt);
    if (this.biteTime >= 0) {
      this.biteTime += dt;
      if (this.biteTime >= this.biteDuration) this.biteTime = -1;
    }
    this.flash = Math.max(0, this.flash - dt * 7);
    this.wearLevel = damp(this.wearLevel, 1 - this.healthValue, 3, dt);
    this.pose({
      dt,
      time: elapsed + this.offset,
      gait: (distance / this.strideLength) * Math.PI * 2,
      walk: this.walkWeight,
      emerge: this.emergeWeight,
      phase: this.currentPhase,
      motion: this.motion,
      eat: this.eatWeight,
      biteTime: this.biteTime,
      flinch: this.flinchSpring.update(dt),
      hitFlash: this.flash,
      wear: this.wearLevel,
      death: this.currentPhase === "dying" ? Math.min(1, this.phaseTime / this.deathDuration) : 0,
    });
  }

  settle(gaitPhase = 0.6): void {
    this.currentPhase = "walking";
    this.walkWeight = 1;
    this.emergeWeight = 0;
    this.body.position.y = 0;
    this.wearLevel = 1 - this.healthValue;
    // Run the springs to rest at this pose.
    for (let i = 0; i < 90; i++) {
      this.pose({
        dt: 1 / 60,
        time: this.offset,
        gait: gaitPhase,
        walk: 1,
        emerge: 0,
        phase: "walking",
        motion: 0,
        eat: 0,
        biteTime: -1,
        flinch: 0,
        hitFlash: 0,
        wear: this.wearLevel,
        death: 0,
      });
    }
  }

  abstract dispose(): void;
  protected abstract pose(frame: EnemyFrame): void;
  protected onBite(): void {}
  protected onHit(): void {}
  protected onDie(): void {}
  protected onHealthChanged(_now: number, _before: number): void {}
}
