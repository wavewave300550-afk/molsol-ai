import { Entity, Player } from "@minecraft/server";
import { isFightingPlayer } from "./combat.js";
import { onJumpPressed } from "./director.js";
import { hint } from "./fx.js";
import { V3 } from "./math.js";

/**
 * Pins a player in place (coils, clamps...) with a fair, readable escape:
 *  - mash JUMP `mashNeeded` times,
 *  - or allies deal `allyDamage` to the captor (report it with `allyHit`),
 *  - or the hold simply times out after `maxTicks`.
 */
export class Capture {
  readonly victim: Player;
  private readonly unsub: () => void;
  private mash = 0;
  private ally = 0;
  private ticks = 0;
  released = false;
  escaped = false;

  constructor(victim: Player, private readonly opts: {
    mashNeeded: number; allyDamage: number; maxTicks: number; hintKey: string; freeKey: string;
    pin: () => V3; onPress?: (count: number) => void;
  }) {
    this.victim = victim;
    this.unsub = onJumpPressed((p) => {
      if (!this.released && p.id === victim.id) {
        this.mash++;
        opts.onPress?.(this.mash);
      }
    });
    hint(victim, opts.hintKey);
  }

  allyHit(attacker: Entity | undefined, amount: number): void {
    if (this.released || !attacker || attacker.id === this.victim.id || attacker.typeId !== "minecraft:player") return;
    this.ally += amount;
  }

  /** Call every tick; returns false once the capture is over. */
  step(): boolean {
    if (this.released) return false;
    if (!isFightingPlayer(this.victim)) {
      this.release(false);
      return false;
    }
    this.ticks++;
    try {
      this.victim.teleport(this.opts.pin(), { keepVelocity: false });
      this.victim.addEffect("slowness", 6, { amplifier: 4, showParticles: false });
    } catch {
      // ignore
    }
    if (this.ticks % 10 === 0) hint(this.victim, this.opts.hintKey);
    if (this.mash >= this.opts.mashNeeded || this.ally >= this.opts.allyDamage) {
      this.release(true);
      return false;
    }
    if (this.ticks >= this.opts.maxTicks) {
      this.release(false);
      return false;
    }
    return true;
  }

  release(escaped: boolean): void {
    if (this.released) return;
    this.released = true;
    this.escaped = escaped;
    this.unsub();
    try {
      this.victim.removeEffect("slowness");
      if (escaped) hint(this.victim, this.opts.freeKey);
    } catch {
      // ignore
    }
  }
}
