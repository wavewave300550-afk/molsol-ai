import { Dimension, Entity, Player, Vector3 } from "@minecraft/server";
import { PROP } from "../generated/constants.js";
import { Cinema } from "./cinema.js";
import { VfxGroup } from "./fx.js";
import { Timeline } from "./timeline.js";
import { angleDelta, len, mul, sub } from "./math.js";
import { data, now, save } from "./store.js";

/** Where the companion should be this tick. */
export interface Motion {
  pos: Vector3;
  yaw: number;
  /** fraction of the remaining distance covered per tick */
  gain?: number;
  /** blocks per tick */
  maxSpeed?: number;
  /** teleport there instantly (once) */
  snap?: boolean;
}

export interface AbilityRun {
  /** Advance one tick; return false when finished. */
  tick(): boolean;
  /** Forced stop: dismissal, owner leaving, dimension change. */
  cancel?(): void;
  /** The ability item was used while this ability runs; return true if handled (e.g. land). */
  use?(): boolean;
}

export interface AbilityDef {
  id: string;
  /** texture path for the Codex button */
  icon: string;
  /** seconds; starts when the ability ends */
  cooldown: number;
  /** returns a running ability, or a lang key explaining why it cannot start */
  start(c: Companion): AbilityRun | string;
}

export interface CompanionDef {
  id: string;
  entity: string;
  icon: string;
  poses: Readonly<Record<string, number>>;
  abilities: AbilityDef[];
  /** cinematic arrival */
  summon(c: Companion): Timeline;
  /** cinematic farewell; the entity is removed when it ends */
  dismiss(c: Companion): Timeline;
  /** quiet re-creation next to the owner (rejoin, dimension change, recovery) */
  appear(c: Companion): void;
  /** follow target while idle */
  follow(c: Companion): Motion;
}

export interface Host {
  track(e: Entity): void;
  untrack(id: string): void;
  flashHud(p: Player, ticks?: number): void;
}

export type CompanionState = "summoning" | "idle" | "ability" | "dismissing" | "gone";

/**
 * One summoned companion. Owns its entity, its scenery and whatever sequence or
 * ability is running, and drives the entity's movement every tick.
 */
export class Companion {
  entity?: Entity;
  state: CompanionState = "summoning";
  /** ticks since summoned */
  t = 0;
  followYaw: number;
  /** companion tick at which the owner was last riding it (crouch-to-dismount must not cycle) */
  riddenAt = -1000;
  motion?: Motion | "free";
  readonly vfx: VfxGroup;
  readonly cine: Cinema;
  ability?: AbilityDef;
  private run?: AbilityRun;
  private seq?: Timeline;
  private seqEnd?: () => void;
  private props = new Map<string, number>();
  private lostTicks = 0;
  private lastYaw = NaN;

  constructor(
    readonly owner: Player,
    readonly def: CompanionDef,
    readonly host: Host,
  ) {
    this.vfx = new VfxGroup(
      (e) => host.track(e),
      (id) => host.untrack(id),
    );
    this.cine = new Cinema(owner);
    this.followYaw = owner.getRotation().y;
  }

  get dim(): Dimension {
    return this.owner.dimension;
  }

  get valid(): boolean {
    return !!this.entity && this.entity.isValid;
  }

  get location(): Vector3 {
    return this.valid ? this.entity!.location : this.owner.location;
  }

  // ------------------------------------------------------------------ entity

  spawn(at: Vector3, yaw: number, pose: number, size: number): Entity {
    this.removeEntity();
    this.props.clear();
    this.lastYaw = NaN;
    const e = this.dim.spawnEntity(this.def.entity, at, { initialRotation: yaw });
    this.entity = e;
    this.host.track(e);
    try {
      e.setDynamicProperty("mythos:owner", this.owner.id);
    } catch {
      // not fatal
    }
    this.prop(PROP.pose, pose);
    this.prop(PROP.size, size);
    this.prop(PROP.curl, 0);
    this.followYaw = yaw;
    return e;
  }

  prop(key: string, value: number): void {
    if (this.props.get(key) === value) return;
    this.props.set(key, value);
    try {
      this.entity?.setProperty(key, value);
    } catch {
      // invalid entity
    }
  }

  pose(name: string): void {
    const id = this.def.poses[name];
    if (id !== undefined) this.prop(PROP.pose, id);
  }

  size(v: number): void {
    this.prop(PROP.size, Math.round(v * 1000) / 1000);
  }

  curl(v: number): void {
    this.prop(PROP.curl, Math.round(v * 100) / 100);
  }

  event(name: string): void {
    try {
      this.entity?.triggerEvent(name);
    } catch {
      // invalid entity
    }
  }

  hold(pos: Vector3, yaw: number, gain = 0.3, snap = false, maxSpeed = 2.4): void {
    this.motion = { pos, yaw, gain, snap, maxSpeed };
  }

  follow(): void {
    this.motion = undefined;
  }

  free(): void {
    this.motion = "free";
  }

  // ------------------------------------------------------------------ lifecycle

  summon(cinematic: boolean): void {
    const d = data(this.owner);
    d.active = this.def.id;
    save(this.owner);
    if (cinematic) {
      this.state = "summoning";
      this.play(this.def.summon(this), () => {
        this.state = "idle";
        this.follow();
        this.host.flashHud(this.owner, 80);
      });
    } else {
      this.def.appear(this);
      this.state = "idle";
    }
  }

  dismiss(): void {
    if (this.state === "dismissing" || this.state === "gone") return;
    this.stopAll();
    const d = data(this.owner);
    d.active = "";
    save(this.owner);
    if (!this.valid) {
      this.destroy();
      return;
    }
    this.state = "dismissing";
    this.play(this.def.dismiss(this), () => this.destroy());
  }

  /** Remove everything immediately (owner left, errors). */
  destroy(): void {
    this.stopAll();
    this.cine.clear();
    this.vfx.clear();
    this.removeEntity();
    this.state = "gone";
  }

  /** Stop a running ability (e.g. the owner died) and return to following. */
  interrupt(): void {
    if (this.state === "ability") this.stopAll();
  }

  /** Move to another dimension or recover a lost entity: quiet re-creation, nothing carried over. */
  reappear(): void {
    this.stopAll();
    this.vfx.clear();
    this.removeEntity();
    this.def.appear(this);
    this.state = "idle";
  }

  private play(tl: Timeline, onEnd: () => void): void {
    this.seq = tl;
    this.seqEnd = onEnd;
  }

  private stopAll(): void {
    if (this.run) {
      const r = this.run;
      this.run = undefined;
      try {
        r.cancel?.();
      } catch (e) {
        console.warn(`[mythos] cancel failed: ${e}`);
      }
      this.finishAbility();
    }
    this.seq = undefined;
    this.seqEnd = undefined;
    this.cine.clear();
  }

  private removeEntity(): void {
    if (this.entity) {
      const id = this.entity.id;
      try {
        if (this.entity.isValid) this.entity.remove();
      } catch {
        // already gone
      }
      this.host.untrack(id);
    }
    this.entity = undefined;
  }

  // ------------------------------------------------------------------ abilities

  cooldownKey(a: AbilityDef): string {
    return `${this.def.id}/${a.id}`;
  }

  /** Seconds until the ability is ready (clamped, so a world clock set backwards cannot extend it). */
  cooldownLeft(a: AbilityDef): number {
    const ready = data(this.owner).cd[this.cooldownKey(a)] ?? 0;
    return Math.min(a.cooldown, Math.max(0, (ready - now()) / 20));
  }

  /** Index of the running ability, or -1. */
  get activeIndex(): number {
    return this.ability ? this.def.abilities.indexOf(this.ability) : -1;
  }

  /** Forward an ability-item use to the running ability (e.g. land during flight). */
  useActive(): boolean {
    try {
      return this.run?.use?.() ?? false;
    } catch {
      return false;
    }
  }

  /** Start an ability; returns a lang key if it could not start. */
  startAbility(index: number): string | undefined {
    if (this.state === "summoning" || this.state === "dismissing") return "msg.busy_arriving";
    if (this.state === "ability") return "msg.busy";
    if (!this.valid) return "msg.unavailable";
    const a = this.def.abilities[index];
    if (!a) return "msg.unavailable";
    if (this.cooldownLeft(a) > 0) return "msg.cooldown";
    const r = a.start(this);
    if (typeof r === "string") return r;
    this.run = r;
    this.ability = a;
    this.state = "ability";
    return undefined;
  }

  private finishAbility(): void {
    const a = this.ability;
    this.ability = undefined;
    if (a) {
      const d = data(this.owner);
      d.cd[this.cooldownKey(a)] = now() + Math.round(a.cooldown * 20);
      save(this.owner);
    }
    if (this.state === "ability") this.state = "idle";
    if (this.motion !== undefined) this.follow();
    this.host.flashHud(this.owner, 60);
  }

  // ------------------------------------------------------------------ tick

  tick(): void {
    this.t++;
    if (this.state === "gone") return;
    if (!this.owner.isValid) {
      this.destroy();
      return;
    }
    // the arrival sequence creates the entity on its first step
    const awaitingSpawn = this.state === "summoning" && !this.entity && !!this.seq;
    if (!this.valid && !awaitingSpawn) {
      // unloaded or killed: give it a moment, then quietly re-create next to the owner
      if (this.state === "dismissing") {
        this.destroy();
        return;
      }
      if (++this.lostTicks > 20) {
        this.lostTicks = 0;
        this.reappear();
      }
      return;
    }
    this.lostTicks = 0;
    if (this.seq && !this.seq.update()) {
      const end = this.seqEnd;
      this.seq = undefined;
      this.seqEnd = undefined;
      end?.();
      if ((this.state as CompanionState) === "gone") return;
    }
    if (this.run) {
      let alive = false;
      try {
        alive = this.run.tick();
      } catch (e) {
        console.warn(`[mythos] ability failed: ${e}`);
      }
      if (!alive) {
        this.run = undefined;
        this.finishAbility();
      }
    }
    this.drive();
  }

  private drive(): void {
    const e = this.entity;
    if (!e || this.motion === "free") return;
    const m = this.motion ?? this.def.follow(this);
    try {
      const d = sub(m.pos, e.location);
      const dl = len(d);
      if (m.snap || dl > 24) {
        e.teleport(m.pos, { rotation: { x: 0, y: m.yaw } });
        this.lastYaw = m.yaw;
        if (m.snap && this.motion) this.motion = { ...m, snap: false };
        return;
      }
      // velocity-driven so clients interpolate the motion smoothly
      let v = mul(d, m.gain ?? 0.3);
      const vmax = m.maxSpeed ?? 2.4;
      const vl = len(v);
      if (vl > vmax) v = mul(v, vmax / vl);
      e.clearVelocity();
      if (vl > 0.0004) e.applyImpulse(v);
      if (Number.isNaN(this.lastYaw) || Math.abs(angleDelta(this.lastYaw, m.yaw)) > 0.05) {
        e.setRotation({ x: 0, y: m.yaw });
        this.lastYaw = m.yaw;
      }
    } catch {
      // entity became invalid mid-tick
    }
  }
}
