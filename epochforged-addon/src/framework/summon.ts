import { Dimension, Entity, EntityHurtAfterEvent, EntityHurtBeforeEvent } from "@minecraft/server";
import type { Boss } from "./boss.js";
import { V3, yawOf, sub } from "./math.js";

export const summonRegistry = new Map<string, Summon>();

/** A temporary entity owned by a boss (machine, projectile prop, restraint...). */
export abstract class Summon {
  readonly entity: Entity;
  readonly owner: Boss;
  readonly dim: Dimension;
  readonly id: string;
  age = 0;
  life: number;
  dying = false;
  private dyingLeft = 0;
  private stateCache = -1;
  private boundTo?: ReadonlySet<string>;
  gone = false;

  constructor(owner: Boss, typeId: string, at: V3, life: number, facing?: V3) {
    this.owner = owner;
    this.dim = owner.dim;
    this.life = life;
    this.entity = this.dim.spawnEntity(typeId, at);
    this.id = this.entity.id;
    if (facing) this.faceDir(sub(facing, at));
    summonRegistry.set(this.id, this);
    owner.summons.add(this);
  }

  /** Disassemble automatically once the owner is no longer running one of these acts. */
  bind(actNames: readonly string[]): this {
    this.boundTo = new Set(actNames);
    return this;
  }

  /** Release the chain binding (e.g. a spear that has been thrown keeps flying on its own). */
  unbind(): this {
    this.boundTo = undefined;
    return this;
  }

  get valid(): boolean {
    return !this.gone && this.entity.isValid;
  }

  get loc(): V3 {
    return this.entity.location;
  }

  setState(n: number): void {
    if (n === this.stateCache || !this.valid) return;
    this.stateCache = n;
    this.entity.setProperty("epf:state", n);
  }

  setProp(name: string, n: number): void {
    if (this.valid) this.entity.setProperty(name, n);
  }

  faceDir(d: V3): void {
    if (this.valid && (Math.abs(d.x) > 1e-4 || Math.abs(d.z) > 1e-4)) this.entity.setRotation({ x: 0, y: yawOf(d) });
  }

  tick(): void {
    if (!this.valid) {
      this.unregister();
      return;
    }
    this.age++;
    if (this.dying) {
      if (--this.dyingLeft <= 0) this.remove();
      return;
    }
    if (this.age >= this.life) {
      this.dismiss();
      return;
    }
    if (this.boundTo && !this.boundTo.has(this.owner.act?.name ?? "")) {
      this.dismiss();
      return;
    }
    this.update();
  }

  protected abstract update(): void;

  /** Starts disassembly; returns the ticks it needs before removal. */
  protected disassemble(): number {
    return 0;
  }

  dismiss(): void {
    if (this.dying || this.gone) return;
    this.dying = true;
    this.onDismiss();
    this.dyingLeft = this.valid ? this.disassemble() : 0;
    if (this.dyingLeft <= 0) this.remove();
  }

  protected onDismiss(): void {
    // hook for subclasses
  }

  remove(): void {
    if (this.gone) return;
    this.onDismiss();
    try {
      if (this.entity.isValid) this.entity.remove();
    } catch {
      // already gone
    }
    this.unregister();
  }

  private unregister(): void {
    this.gone = true;
    summonRegistry.delete(this.id);
    this.owner.summons.delete(this);
  }

  /** Machines ignore damage unless a subclass says otherwise. */
  beforeHurt(ev: EntityHurtBeforeEvent): void {
    ev.cancel = true;
  }

  afterHurt(_ev: EntityHurtAfterEvent): void {
    // hook
  }
}

/** Script-driven prop (bulb, gear bomb, cannonball, bolt) with an update callback. */
export class Prop extends Summon {
  private fn: (p: Prop) => void;
  data: Record<string, number> = {};

  constructor(owner: Boss, variant: number, at: V3, life: number, fn: (p: Prop) => void) {
    super(owner, "epf:prop", at, life);
    this.entity.setProperty("epf:variant", variant);
    this.fn = fn;
  }

  protected update(): void {
    this.fn(this);
  }

  /** Replace the per-tick behaviour (e.g. a hovering spear that gets thrown). */
  setUpdate(fn: (p: Prop) => void): void {
    this.fn = fn;
  }

  moveTo(p: V3, facing?: V3): void {
    if (!this.valid) return;
    try {
      this.entity.teleport(p, facing ? { facingLocation: facing } : undefined);
    } catch {
      this.remove();
    }
  }
}
