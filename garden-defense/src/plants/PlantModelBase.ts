import { Group, Matrix4, type Object3D, Vector3 } from "three";
import { Spring } from "../utils/easing.ts";
import { damp } from "../utils/math.ts";
import type { PlantModel, PlantMood } from "./types.ts";

/** Everything a species needs to pose its rig for one frame. */
export interface PlantFrame {
  dt: number;
  /** Game time plus a per-plant offset, so neighbours never move in lockstep. */
  time: number;
  /** Seconds since planting started (Infinity once fully grown). */
  growTime: number;
  /** Squash & stretch spring (0 at rest, positive = squashed). */
  squash: number;
  /** Side-to-side wobble spring (radians-ish). */
  wobble: number;
  mood: PlantMood;
  /** Idle motion strength (0 for reduced motion). */
  motion: number;
  /** True while an enemy is in range. */
  alert: boolean;
  /** 0..1 build-up before a shot (cheeks swelling); 0 when not attacking. */
  charge: number;
  /** Recoil spring after a shot (positive = pushed back). */
  recoil: number;
  /** Flinch spring after being hurt (positive = recoiling away). */
  flinch: number;
  /** Smoothed damage, 0 healthy → 1 nearly gone: wilting, droop, colour loss. */
  wilt: number;
  /** Defeat animation progress, 0..1 (0 while alive). */
  death: number;
  /** Energy building up before a release, 0..1 (producers only). */
  energy: number;
  /** Seconds since energy was released, or -1 when not releasing. */
  release: number;
  /** Single-use plants: fuse progress 0 → 1 (pods swelling); 0 when not lit. */
  fuse: number;
  /** Single-use plants: seconds since the burst, or -1 before it. */
  burst: number;
  /** 1 the instant the spines prick a biter, fading quickly (thorny plants). */
  prick: number;
  /** Boomerang shooters: seconds since it caught a returning shot, or -1. */
  caught: number;
  /** Devourers: seconds since `devour()` (the lunge, gulp and chewing), or -1; it stays counting until the burp. */
  devour: number;
  /** Devourers: digestion left, 1 just swallowed → 0 done (0 when not digesting). */
  digestion: number;
  /** Devourers: seconds since `burp()`, or -1. */
  burp: number;
  /** Shy plants: seconds since `shelter()`, or -1 once fully reopened. */
  shelter: number;
  /** Shy plants: seconds the shield lasts and the slow reopening after it (from the last `shelter()`). */
  shieldTime: number;
  recoverTime: number;
  /** Shy plants: 1 the instant a bite bounces off the shield, fading quickly. */
  shieldHit: number;
}

const _inverse = new Matrix4();

/**
 * Shared behaviour for plant characters: the growth timeline, poke reactions,
 * mood timers, the combat timeline (alert → wind-up → release → recoil,
 * flinching, wilting, defeat) and the springs that give everything a cartoon
 * bounce. Species subclass it and implement `pose()` to drive their own rig.
 */
export abstract class PlantModelBase implements PlantModel {
  readonly root = new Group();
  /** Everything visible; species add their parts here (it sinks on defeat). */
  protected readonly content = new Group();
  motion = 1;
  /** How long the planting sequence lasts, in seconds. */
  protected growDuration = 1.2;
  /** Wind-up before a projectile leaves, in seconds. */
  protected attackWindup = 0.2;
  /** How long the defeat animation lasts, in seconds. */
  protected deathDuration = 1.4;
  /** Seconds from `produce()` until the energy emerges. */
  protected releaseDelay = 0.3;
  /** How long the release animation lasts, in seconds. */
  protected releaseDuration = 1.4;
  /** Where released energy emerges (producers set this). */
  protected produceMarker: Object3D | null = null;
  /** Single-use plants: seconds from `ignite()` to the burst. */
  protected fuseDuration = 0.9;
  /** Single-use plants: seconds the burst animation lasts before the plant is gone. */
  protected burstDuration = 0.6;
  /** Where a burst comes from (single-use plants set this). */
  protected burstMarker: Object3D | null = null;
  /** Devourers: seconds the burp animation lasts (until it is ready to swallow again). */
  protected burpDuration = 1.2;
  /** Devourers: seconds from `devour()` until the mouth is over the zombie. */
  protected devourReach = 0.45;
  /** Where swallowed zombies go (devourers set this; falls back to the muzzle). */
  protected mouthMarker: Object3D | null = null;
  private fuseTime = -1;
  private burstTime = -1;
  private caughtTime = -1;
  private devourTime = -1;
  private digestLevel = 0;
  private burpTime = -1;
  private shelterTime = -1;
  private shieldSeconds = 0;
  private recoverSeconds = 0;
  private shieldHitLevel = 0;
  private prickLevel = 0;
  private energyLevel = 0;
  private releaseTime = -1;
  private growTime = Number.POSITIVE_INFINITY;
  private readonly squash = new Spring(210, 10);
  private readonly wobble = new Spring(70, 5.5);
  private readonly recoilSpring = new Spring(150, 9);
  private readonly flinchSpring = new Spring(120, 8);
  private mood: PlantMood = "idle";
  private moodTimer = 0;
  private readonly offset = Math.random() * 100;
  protected muzzleMarker: Object3D | null = null;
  private alertTarget: Vector3 | null = null;
  private attackTime = -1;
  private healthValue = 1;
  private wiltLevel = 0;
  private deathTime = -1;

  constructor() {
    this.content.name = "content";
    this.root.add(this.content);
  }

  playPlanting(): void {
    this.growTime = 0;
    this.setMood("happy", this.growDuration + 1.6);
  }

  poke(): void {
    if (this.dying) return;
    this.squash.impulse(5);
    this.wobble.impulse(Math.random() < 0.5 ? -2.4 : 2.4);
    this.setMood("happy", 1.4);
    this.onPoke();
  }

  setMood(mood: PlantMood, seconds = 0): void {
    this.mood = mood;
    this.moodTimer = seconds;
  }

  get isAnimating(): boolean {
    return (
      this.growTime < this.growDuration + 0.4 ||
      !this.squash.resting ||
      !this.wobble.resting ||
      this.dying ||
      this.releaseTime >= 0 ||
      this.fuseTime >= 0 ||
      this.prickLevel > 0 ||
      this.caughtTime >= 0 ||
      this.devourTime >= 0 ||
      this.burpTime >= 0 ||
      this.shelterTime >= 0 ||
      this.shieldHitLevel > 0
    );
  }

  get ready(): boolean {
    return !this.dying && !this.spent && this.growTime >= this.growDuration;
  }

  get dying(): boolean {
    return this.deathTime >= 0;
  }

  get finished(): boolean {
    return this.deathTime >= this.deathDuration || this.burstTime >= this.burstDuration;
  }

  get igniting(): boolean {
    return this.fuseTime >= 0 && this.burstTime < 0;
  }

  get spent(): boolean {
    return this.burstTime >= 0;
  }

  ignite(): number {
    if (this.dying || this.spent || this.fuseTime >= 0) return 0;
    this.fuseTime = 0;
    this.setMood("surprised", this.fuseDuration + 1);
    this.onIgnite();
    return this.fuseDuration;
  }

  detonate(): void {
    if (this.spent) return;
    if (this.fuseTime < 0) this.fuseTime = this.fuseDuration;
    this.burstTime = 0;
    this.alertTarget = null;
    this.onDetonate();
  }

  getBurstOrigin(position: Vector3): boolean {
    const marker = this.burstMarker ?? this.produceMarker ?? this.muzzleMarker;
    if (!marker) return false;
    this.root.updateMatrixWorld(true);
    marker.getWorldPosition(position);
    return true;
  }

  prick(): void {
    if (this.dying) return;
    this.prickLevel = 1;
    this.onPrick();
  }

  catchShot(): void {
    if (this.dying) return;
    this.caughtTime = 0;
    this.onCatch();
  }

  devour(target: Vector3): number {
    if (this.dying || this.devourTime >= 0 || this.burpTime >= 0) return 0;
    this.setAlert(target);
    this.devourTime = 0;
    this.digestLevel = 0;
    this.setMood("happy", this.devourReach + 1.5);
    this.onDevour();
    return this.devourReach;
  }

  setDigestion(remaining: number): void {
    if (this.dying) return;
    this.digestLevel = Math.max(0, Math.min(1, remaining));
  }

  burp(): number {
    if (this.dying) return 0;
    this.devourTime = -1;
    this.digestLevel = 0;
    this.burpTime = 0;
    this.setMood("happy", this.burpDuration + 0.6);
    this.onBurp();
    return this.burpDuration;
  }

  getMouth(position: Vector3): boolean {
    const marker = this.mouthMarker ?? this.muzzleMarker;
    if (!marker) return false;
    this.root.updateMatrixWorld(true);
    marker.getWorldPosition(position);
    return true;
  }

  shelter(shield: number, recover: number): void {
    if (this.dying) return;
    this.shelterTime = 0;
    this.shieldSeconds = Math.max(0, shield);
    this.recoverSeconds = Math.max(0, recover);
    this.setMood("surprised", Math.min(1.2, shield));
    this.onShelter();
  }

  shieldHit(): void {
    if (this.dying) return;
    this.shieldHitLevel = 1;
    this.onShieldHit();
  }

  /** True between `attack()` and the moment the projectile leaves. */
  get winding(): boolean {
    return this.attackTime >= 0 && this.attackTime < this.attackWindup;
  }

  setAlert(target: Vector3 | null): void {
    if (this.dying || this.spent) return;
    if (!target) {
      this.alertTarget = null;
      return;
    }
    if (!this.alertTarget) {
      this.alertTarget = new Vector3();
      this.onAlert();
    }
    // Keep the threat in the model's own space so species can look at it.
    this.root.updateMatrixWorld();
    this.alertTarget.copy(target).applyMatrix4(_inverse.copy(this.root.matrixWorld).invert());
  }

  attack(): number {
    if (this.dying) return 0;
    this.attackTime = 0;
    return this.attackWindup;
  }

  hurt(): void {
    if (this.dying) return;
    this.flinchSpring.impulse(7);
    this.squash.impulse(4);
    this.wobble.impulse(Math.random() < 0.5 ? -1.6 : 1.6);
    this.setMood("hurt", 0.45);
    this.onHurt();
  }

  setHealth(fraction: number): void {
    this.healthValue = Math.max(0, Math.min(1, fraction));
  }

  /** Current health fraction (1 full). */
  protected get health(): number {
    return this.healthValue;
  }

  setEnergy(fraction: number): void {
    if (this.dying) return;
    this.energyLevel = Math.max(0, Math.min(1, fraction));
  }

  produce(): number {
    if (this.dying) return 0;
    this.energyLevel = 0;
    this.releaseTime = 0;
    this.onProduce();
    return this.releaseDelay;
  }

  getProduceOrigin(position: Vector3): boolean {
    if (!this.produceMarker) return false;
    this.root.updateMatrixWorld(true);
    this.produceMarker.getWorldPosition(position);
    return true;
  }

  die(): void {
    if (this.dying || this.spent) return;
    this.deathTime = 0;
    this.alertTarget = null;
    this.attackTime = -1;
    this.energyLevel = 0;
    this.releaseTime = -1;
    this.devourTime = this.burpTime = this.shelterTime = this.caughtTime = -1;
    this.digestLevel = 0;
    this.setMood("surprised", this.deathDuration);
    this.onDie();
  }

  settle(): void {
    this.growTime = Number.POSITIVE_INFINITY;
    this.squash.value = this.squash.velocity = 0;
    this.wobble.value = this.wobble.velocity = 0;
    this.recoilSpring.value = this.recoilSpring.velocity = 0;
    this.flinchSpring.value = this.flinchSpring.velocity = 0;
    this.wiltLevel = 1 - this.healthValue;
    this.caughtTime = this.burpTime = this.shelterTime = -1;
    this.shieldHitLevel = 0;
    this.pose(this.frame(0, 0, 0));
    this.onSettle();
  }

  update(dt: number, elapsed: number): void {
    if (this.growTime !== Number.POSITIVE_INFINITY) {
      this.growTime += dt;
      if (this.growTime > this.growDuration + 2) this.growTime = Number.POSITIVE_INFINITY;
    }
    if (this.moodTimer > 0) {
      this.moodTimer -= dt;
      if (this.moodTimer <= 0) this.mood = "idle";
    }
    if (this.mood === "idle" && this.alertTarget) this.mood = "focused";
    if (this.mood === "focused" && !this.alertTarget && this.moodTimer <= 0) this.mood = "idle";

    if (this.attackTime >= 0) {
      const before = this.attackTime;
      this.attackTime += dt;
      if (before < this.attackWindup && this.attackTime >= this.attackWindup) {
        // Release: the nozzle stretches out, then the whole plant kicks back.
        this.squash.impulse(-6);
        this.recoilSpring.impulse(9);
        this.onRelease();
      }
      if (this.attackTime > this.attackWindup + 0.8) this.attackTime = -1;
    }
    if (this.deathTime >= 0) this.deathTime = Math.min(this.deathDuration, this.deathTime + dt);
    if (this.fuseTime >= 0 && this.burstTime < 0) this.fuseTime = Math.min(this.fuseDuration, this.fuseTime + dt);
    if (this.burstTime >= 0) this.burstTime = Math.min(this.burstDuration, this.burstTime + dt);
    this.prickLevel = Math.max(0, this.prickLevel - dt * 4);
    this.shieldHitLevel = Math.max(0, this.shieldHitLevel - dt * 3);
    if (this.caughtTime >= 0) {
      this.caughtTime += dt;
      if (this.caughtTime > 1) this.caughtTime = -1;
    }
    if (this.devourTime >= 0) this.devourTime += dt;
    if (this.burpTime >= 0) {
      this.burpTime += dt;
      if (this.burpTime > this.burpDuration) this.burpTime = -1;
    }
    if (this.shelterTime >= 0) {
      this.shelterTime += dt;
      if (this.shelterTime > this.shieldSeconds + this.recoverSeconds) this.shelterTime = -1;
    }
    if (this.releaseTime >= 0) {
      this.releaseTime += dt;
      if (this.releaseTime > this.releaseDuration) this.releaseTime = -1;
    }
    // Damage shows gradually, and wilting deepens a little after each bite.
    this.wiltLevel = damp(this.wiltLevel, 1 - this.healthValue, 2.2, dt);
    this.pose(this.frame(dt, elapsed + this.offset, this.motion));
  }

  private frame(dt: number, time: number, motion: number): PlantFrame {
    const t = this.attackTime;
    const charge = t >= 0 && t < this.attackWindup ? Math.sin((t / this.attackWindup) * Math.PI * 0.5) : 0;
    return {
      dt,
      time,
      growTime: this.growTime,
      squash: dt > 0 ? this.squash.update(dt) : this.squash.value,
      wobble: dt > 0 ? this.wobble.update(dt) : this.wobble.value,
      mood: this.mood,
      motion,
      alert: !!this.alertTarget,
      charge,
      recoil: dt > 0 ? this.recoilSpring.update(dt) : this.recoilSpring.value,
      flinch: dt > 0 ? this.flinchSpring.update(dt) : this.flinchSpring.value,
      wilt: this.wiltLevel,
      death: this.deathTime >= 0 ? this.deathTime / this.deathDuration : 0,
      energy: this.energyLevel,
      release: this.releaseTime,
      fuse: this.fuseTime >= 0 ? Math.min(1, this.fuseTime / this.fuseDuration) : 0,
      burst: this.burstTime,
      prick: this.prickLevel,
      caught: this.caughtTime,
      devour: this.devourTime,
      digestion: this.digestLevel,
      burp: this.burpTime,
      shelter: this.shelterTime,
      shieldTime: this.shieldSeconds,
      recoverTime: this.recoverSeconds,
      shieldHit: this.shieldHitLevel,
    };
  }

  /** The threat's position in model space, or null. */
  protected get threat(): Vector3 | null {
    return this.alertTarget;
  }

  getMuzzle(position: Vector3, direction: Vector3): boolean {
    if (!this.muzzleMarker) return false;
    this.root.updateMatrixWorld(true);
    this.muzzleMarker.getWorldPosition(position);
    direction.set(1, 0, 0).transformDirection(this.muzzleMarker.matrixWorld);
    return true;
  }

  abstract lookAt(direction: Vector3): void;
  abstract dispose(): void;
  /** Drive the rig for one frame. */
  protected abstract pose(frame: PlantFrame): void;
  protected onPoke(): void {}
  protected onSettle(): void {}
  protected onAlert(): void {}
  protected onRelease(): void {}
  protected onHurt(): void {}
  protected onDie(): void {}
  protected onProduce(): void {}
  protected onIgnite(): void {}
  protected onDetonate(): void {}
  protected onPrick(): void {}
  protected onCatch(): void {}
  protected onDevour(): void {}
  protected onBurp(): void {}
  protected onShelter(): void {}
  protected onShieldHit(): void {}
}
