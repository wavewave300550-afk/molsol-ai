import { Dimension, Entity, Player, system, world } from "@minecraft/server";
import { FAMILY } from "../generated/constants.js";
import { Companion, CompanionDef, Host } from "./companion.js";
import { data, forget, save } from "./store.js";

/**
 * Registry of companion types and of every summoned companion (one per player).
 * Tracks each entity the add-on spawns so anything left over from a previous
 * session, a crash or an unloaded chunk is swept away as soon as it loads.
 */
export class Manager implements Host {
  readonly defs = new Map<string, CompanionDef>();
  readonly companions = new Map<string, Companion>();
  private tracked = new Set<string>();
  private hudUntil = new Map<string, number>();

  register(def: CompanionDef): void {
    this.defs.set(def.id, def);
  }

  get defaultDef(): CompanionDef {
    return [...this.defs.values()][0];
  }

  track(e: Entity): void {
    this.tracked.add(e.id);
  }

  untrack(id: string): void {
    this.tracked.delete(id);
  }

  flashHud(p: Player, ticks = 60): void {
    this.hudUntil.set(p.id, system.currentTick + ticks);
  }

  hudFlashing(p: Player): boolean {
    return (this.hudUntil.get(p.id) ?? 0) > system.currentTick;
  }

  get(p: Player): Companion | undefined {
    const c = this.companions.get(p.id);
    return c && c.state !== "gone" ? c : undefined;
  }

  /** Summon; returns a lang key if refused. */
  summon(p: Player, defId?: string, cinematic = true): string | undefined {
    if (this.get(p)) return "msg.already";
    const def = (defId && this.defs.get(defId)) || this.defaultDef;
    const c = new Companion(p, def, this);
    this.companions.set(p.id, c);
    try {
      c.summon(cinematic);
    } catch (e) {
      console.warn(`[mythos] summon failed: ${e}`);
      c.destroy();
      this.companions.delete(p.id);
      return "msg.summon_failed";
    }
    return undefined;
  }

  dismiss(p: Player): string | undefined {
    const c = this.get(p);
    if (!c) return "msg.none";
    if (c.state === "summoning") return "msg.busy_arriving";
    c.dismiss();
    return undefined;
  }

  tick(): void {
    for (const [id, c] of this.companions) {
      try {
        c.tick();
      } catch (e) {
        console.warn(`[mythos] companion tick failed: ${e}`);
      }
      if (c.state === "gone") this.companions.delete(id);
    }
  }

  onPlayerLeave(playerId: string): void {
    const c = this.companions.get(playerId);
    if (c) {
      c.destroy();
      this.companions.delete(playerId);
    }
    this.hudUntil.delete(playerId);
    forget(playerId);
  }

  /** Re-summon quietly if the player had a companion out when they left. */
  onPlayerJoin(p: Player): void {
    const d = data(p);
    if (d.active && !this.get(p)) {
      if (this.defs.has(d.active)) this.summon(p, d.active, false);
      else {
        d.active = "";
        save(p);
      }
    }
  }

  onDimensionChange(p: Player): void {
    const c = this.get(p);
    if (!c) return;
    c.destroy();
    this.companions.delete(p.id);
    // let the destination chunks load before re-creating the companion there
    system.runTimeout(() => {
      if (p.isValid && !this.get(p)) this.summon(p, c.def.id, false);
    }, 30);
  }

  /** Remove an add-on entity that nothing owns (left over from a previous session). */
  sweepEntity(e: Entity): void {
    try {
      if (!e.isValid || this.tracked.has(e.id)) return;
      if (!e.typeId.startsWith("mythos:")) return;
      e.remove();
    } catch {
      // already gone
    }
  }

  sweepDimension(dim: Dimension): void {
    try {
      for (const e of dim.getEntities({ families: [FAMILY.all] })) this.sweepEntity(e);
    } catch {
      // dimension unavailable
    }
  }

  sweepAll(): void {
    for (const id of ["minecraft:overworld", "minecraft:nether", "minecraft:the_end"]) {
      try {
        this.sweepDimension(world.getDimension(id));
      } catch {
        // dimension not loaded
      }
    }
  }
}
