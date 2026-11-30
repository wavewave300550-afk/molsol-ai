import { Group } from "three";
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
}

/**
 * Shared lifecycle for enemy characters:
 * - rising: the body climbs out of the ground with a wobble (feet hidden by
 *   the lawn), arms reaching up;
 * - walking: walk weight eases in, so the first steps blend out of the pose;
 * - sinking: the body sinks away, arms flailing, then the enemy is gone.
 * Species subclass it and implement `pose()`.
 */
export abstract class EnemyModelBase implements EnemyModel {
  readonly root = new Group();
  /** Offset group for rising and sinking; species add their rig here. */
  protected readonly body = new Group();
  motion = 1;
  /** World units of stride per full gait cycle (two steps). */
  protected strideLength = 1.2;
  protected riseDuration = 1.6;
  protected sinkDuration = 1.2;
  /** How deep the model starts below the surface when rising. */
  protected buryDepth = 3;
  private currentPhase: EnemyPhase = "walking";
  private phaseTime = 0;
  private walkWeight = 1;
  private emergeWeight = 0;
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

  rise(): void {
    this.currentPhase = "rising";
    this.phaseTime = 0;
    this.walkWeight = 0;
    this.emergeWeight = 1;
    this.body.position.y = -this.buryDepth;
  }

  sink(): void {
    if (this.currentPhase === "sinking" || this.currentPhase === "gone") return;
    this.currentPhase = "sinking";
    this.phaseTime = 0;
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
      this.walkWeight = damp(this.walkWeight, 1, 3.2, dt);
      this.emergeWeight = damp(this.emergeWeight, 0, 5, dt);
      this.body.position.y = 0;
    } else if (this.currentPhase === "sinking") {
      const p = Math.min(1, this.phaseTime / this.sinkDuration);
      this.body.position.y = -this.buryDepth * p * p * p;
      this.emergeWeight = damp(this.emergeWeight, 1, 6, dt);
      this.walkWeight = damp(this.walkWeight, 0.3, 3, dt);
      if (p >= 1) this.currentPhase = "gone";
    }
    this.pose({
      dt,
      time: elapsed + this.offset,
      gait: (distance / this.strideLength) * Math.PI * 2,
      walk: this.walkWeight,
      emerge: this.emergeWeight,
      phase: this.currentPhase,
      motion: this.motion,
    });
  }

  settle(gaitPhase = 0.6): void {
    this.currentPhase = "walking";
    this.walkWeight = 1;
    this.emergeWeight = 0;
    this.body.position.y = 0;
    // Run the springs to rest at this pose.
    for (let i = 0; i < 90; i++) {
      this.pose({ dt: 1 / 60, time: this.offset, gait: gaitPhase, walk: 1, emerge: 0, phase: "walking", motion: 0 });
    }
  }

  abstract dispose(): void;
  protected abstract pose(frame: EnemyFrame): void;
}
