import { EntityComponentTypes, EquipmentSlot, Player, RawMessage, system, world } from "@minecraft/server";
import { ITEM } from "../generated/constants.js";
import { Companion } from "./companion.js";
import { T, join } from "./lang.js";
import { Manager } from "./manager.js";
import { data } from "./store.js";

const SEGMENTS = 10;

export function heldItem(p: Player): string | undefined {
  try {
    return p.getComponent(EntityComponentTypes.Equippable)?.getEquipment(EquipmentSlot.Mainhand)?.typeId;
  } catch {
    return undefined;
  }
}

/** The ability the player has selected for their companion. */
export function selectedIndex(p: Player, c: Companion): number {
  const n = c.def.abilities.length;
  const i = data(p).sel[c.def.id] ?? 0;
  return ((i % n) + n) % n;
}

export function abilityName(defId: string, abilityId: string): RawMessage {
  return T(`${defId}.ability.${abilityId}`);
}

function isRidingCompanion(p: Player, c: Companion): boolean {
  try {
    const on = p.getComponent(EntityComponentTypes.Riding)?.entityRidingOn;
    return !!on && !!c.entity && on.id === c.entity.id;
  } catch {
    return false;
  }
}

/**
 * Action-bar status: companion name, selected ability, its readiness (or a cooldown bar),
 * riding hints, and a row showing every ability's readiness. Also shows short toasts and
 * chimes when an ability becomes ready again.
 */
export class Hud {
  private toasts = new Map<string, { msg: RawMessage; until: number }>();
  private cooling = new Map<string, Set<string>>();

  constructor(private readonly m: Manager) {}

  toast(p: Player, msg: RawMessage, ticks = 40): void {
    this.toasts.set(p.id, { msg, until: system.currentTick + ticks });
    this.show(p, msg);
  }

  forget(playerId: string): void {
    this.toasts.delete(playerId);
    this.cooling.delete(playerId);
  }

  tick(): void {
    for (const p of world.getAllPlayers()) {
      try {
        this.update(p);
      } catch (e) {
        console.warn(`[mythos] hud failed: ${e}`);
      }
    }
  }

  private show(p: Player, msg: RawMessage): void {
    try {
      p.onScreenDisplay.setActionBar(msg);
    } catch {
      // player not ready
    }
  }

  private update(p: Player): void {
    const c = this.m.get(p);
    if (c) this.chime(p, c);
    const toast = this.toasts.get(p.id);
    if (toast) {
      if (toast.until > system.currentTick) {
        this.show(p, toast.msg);
        return;
      }
      this.toasts.delete(p.id);
    }
    const d = data(p);
    if (d.hud === 2) return;
    const held = heldItem(p);
    const holding = held === ITEM.seal || held === ITEM.scepter;
    if (!c) {
      if (holding) this.show(p, join("§6✦ ", T("hud.hint_summon")));
      return;
    }
    const riding = isRidingCompanion(p, c);
    const visible =
      d.hud === 1 || holding || riding || c.state !== "idle" || this.m.hudFlashing(p);
    if (!visible) return;
    this.show(p, this.status(p, c, riding));
  }

  private status(p: Player, c: Companion, riding: boolean): RawMessage {
    const def = c.def;
    const sel = selectedIndex(p, c);
    const a = def.abilities[sel];
    const parts: (string | RawMessage)[] = ["§6✦ §e", T(`${def.id}.name`), " §6✦\n"];
    parts.push("§f", abilityName(def.id, a.id), `§7 (${sel + 1}/${def.abilities.length})\n`);
    if (c.state === "summoning") {
      parts.push("§b", T("hud.arriving"));
    } else if (c.state === "dismissing") {
      parts.push("§7", T("hud.departing"));
    } else if (c.state === "ability" && c.ability) {
      parts.push("§e◆ ", abilityName(def.id, c.ability.id));
      if (riding) parts.push("\n§7", T("hud.flight_hint"));
      else parts.push(" §7", T("hud.active"));
    } else {
      const left = c.cooldownLeft(a);
      if (left <= 0) {
        parts.push("§a● ", T("hud.ready"));
      } else {
        const filled = Math.round((1 - left / a.cooldown) * SEGMENTS);
        parts.push(`§6${"▮".repeat(filled)}§8${"▮".repeat(SEGMENTS - filled)} §f${Math.ceil(left)}s`);
      }
    }
    if (!riding) {
      const dots = def.abilities.map((x, i) => {
        const ready = c.cooldownLeft(x) <= 0;
        const col = c.ability === x ? "§e" : ready ? "§a" : "§8";
        return i === sel ? `§f[${col}◆§f]` : `${col}◇`;
      });
      parts.push("\n", dots.join(" "));
    }
    return join(...parts);
  }

  /** Chime and flash once when an ability comes off cooldown. */
  private chime(p: Player, c: Companion): void {
    let set = this.cooling.get(p.id);
    if (!set) {
      set = new Set();
      this.cooling.set(p.id, set);
    }
    for (const a of c.def.abilities) {
      const key = c.cooldownKey(a);
      const cooling = c.cooldownLeft(a) > 0;
      if (cooling) set.add(key);
      else if (set.delete(key) && c.ability !== a) {
        try {
          p.playSound("mythos.ui.ready", { volume: 0.7 });
        } catch {
          // player not ready
        }
        this.m.flashHud(p, 50);
      }
    }
  }
}
