import { ItemStack, Player, system } from "@minecraft/server";
import { ITEM } from "../generated/constants.js";
import { Hud, abilityName, selectedIndex } from "./hud.js";
import { T, join } from "./lang.js";
import { Manager } from "./manager.js";
import { data, save } from "./store.js";

/** Pentatonic steps for the selection chime (gong, shang, jue, zhi, yu). */
const PENTA = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3];

/** Everything a player can do, shared by items, crouching, the Codex, the dragon and commands. */
export class Actions {
  private last = new Map<string, number>();

  constructor(
    readonly m: Manager,
    readonly hud: Hud,
  ) {}

  /** Ignore a second trigger of the same action within a few ticks (item + block events). */
  debounce(p: Player, ticks = 6): boolean {
    const now = system.currentTick;
    const prev = this.last.get(p.id) ?? -100;
    if (now - prev < ticks) return false;
    this.last.set(p.id, now);
    return true;
  }

  deny(p: Player, key: string, ...args: (string | number | ReturnType<typeof T>)[]): void {
    this.hud.toast(p, join("§c", T(key, ...args)), 50);
    try {
      p.playSound("mythos.ui.denied", { volume: 0.8 });
    } catch {
      // player not ready
    }
  }

  toggleSummon(p: Player): void {
    const c = this.m.get(p);
    const r = c ? this.m.dismiss(p) : this.m.summon(p);
    if (r) this.deny(p, r);
  }

  summon(p: Player): void {
    const r = this.m.summon(p);
    if (r) this.deny(p, r);
  }

  dismiss(p: Player): void {
    const r = this.m.dismiss(p);
    if (r) this.deny(p, r);
  }

  /** Activate the selected (or given) ability. */
  useAbility(p: Player, index?: number): void {
    const c = this.m.get(p);
    if (!c) return this.deny(p, "msg.none");
    if (c.state === "ability" && c.useActive()) return;
    const i = index ?? selectedIndex(p, c);
    const a = c.def.abilities[i];
    if (!a) return;
    const r = c.startAbility(i);
    if (!r) {
      this.hud.toast(p, join("§6✦ §e", abilityName(c.def.id, a.id), " §6✦"), 30);
      return;
    }
    if (r === "msg.cooldown") this.deny(p, r, abilityName(c.def.id, a.id), Math.ceil(c.cooldownLeft(a)));
    else if (r === "msg.busy" && c.ability) this.deny(p, r, abilityName(c.def.id, c.ability.id));
    else this.deny(p, r);
  }

  /** Advance the selected ability by `step`. */
  cycle(p: Player, step = 1): void {
    const c = this.m.get(p);
    if (!c) return;
    this.select(p, selectedIndex(p, c) + step);
  }

  select(p: Player, index: number): void {
    const c = this.m.get(p);
    const def = c?.def ?? this.m.defaultDef;
    const n = def.abilities.length;
    const i = ((index % n) + n) % n;
    const d = data(p);
    d.sel[def.id] = i;
    save(p);
    try {
      p.playSound("mythos.ui.select", { volume: 0.7, pitch: PENTA[i % PENTA.length] });
    } catch {
      // player not ready
    }
    this.m.flashHud(p, 70);
  }

  giveItems(p: Player, quiet = false): void {
    const inv = p.getComponent("minecraft:inventory")?.container;
    if (!inv) return;
    let given = false;
    for (const id of [ITEM.seal, ITEM.scepter]) {
      let has = false;
      for (let s = 0; s < inv.size && !has; s++) has = inv.getItem(s)?.typeId === id;
      if (has) continue;
      const rest = inv.addItem(new ItemStack(id, 1));
      if (rest) p.dimension.spawnItem(rest, p.location);
      given = true;
    }
    if (!quiet) this.hud.toast(p, join("§6✦ ", T(given ? "msg.items_given" : "msg.items_have")), 50);
  }

  /** First join: welcome and the two relics; later joins: bring the companion back. */
  join(p: Player): void {
    const d = data(p);
    if (!d.welcomed) {
      d.welcomed = true;
      save(p);
      this.giveItems(p, true);
      try {
        p.sendMessage(T("msg.welcome"));
        p.playSound("mythos.ui.ready", { volume: 0.8 });
      } catch {
        // player not ready
      }
    }
    this.m.onPlayerJoin(p);
  }
}
