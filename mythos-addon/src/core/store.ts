import { Player, world } from "@minecraft/server";

/** Per-player data persisted in a dynamic property, cached in memory. */
export interface PlayerData {
  /** selected ability index, per companion id */
  sel: Record<string, number>;
  /** world absolute time (ticks) at which each ability is ready again, keyed "companion/ability" */
  cd: Record<string, number>;
  /** companion id that was summoned when the player left ("" if none) */
  active: string;
  welcomed: boolean;
  /** 0 always, 1 only while holding the ability item, 2 off */
  cycle: number;
  /** 0 smart, 1 always, 2 off */
  hud: number;
  shake: boolean;
  /** cinematic camera: 0 smart (first summon + ultimate), 1 always, 2 off */
  cine: number;
  /** the first (cinematic) summon has been seen */
  seenSummon: boolean;
}

const KEY = "mythos:data";
const cache = new Map<string, PlayerData>();

function defaults(): PlayerData {
  return { sel: {}, cd: {}, active: "", welcomed: false, cycle: 0, hud: 0, shake: true, cine: 0, seenSummon: false };
}

export function data(p: Player): PlayerData {
  let d = cache.get(p.id);
  if (d) return d;
  d = defaults();
  try {
    const raw = p.getDynamicProperty(KEY);
    if (typeof raw === "string") Object.assign(d, JSON.parse(raw));
  } catch {
    // corrupt data: keep defaults
  }
  cache.set(p.id, d);
  return d;
}

export function save(p: Player): void {
  const d = cache.get(p.id);
  if (!d) return;
  try {
    p.setDynamicProperty(KEY, JSON.stringify(d));
  } catch {
    // player no longer valid
  }
}

export function forget(playerId: string): void {
  cache.delete(playerId);
}

export const now = (): number => world.getAbsoluteTime();
