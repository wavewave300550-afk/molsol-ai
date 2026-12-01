import { Player, system, world } from "@minecraft/server";
import { DATA_KEY, DATA_VERSION, log } from "./constants.js";

/** Progress for one owned element. */
export interface OwnedElement {
  /** Evolution stage, 1 (Awakened) to 5 (Ascended). */
  stage: number;
  /** World tick (approximate) when it was obtained; informational. */
  since: number;
}

export interface PlayerSettings {
  /** Show the compact cooldown bar above the hotbar. */
  hud: boolean;
  /** Camera shake from heavy impacts. */
  shake: boolean;
  /** Titles and screen flashes for ultimates and unlocks. */
  cinematic: boolean;
}

export interface PlayerStats {
  casts: number;
  ultimates: number;
  evolutions: number;
  purchases: number;
  fusions: number;
}

export interface PlayerData {
  v: number;
  codexGiven: boolean;
  starter?: string;
  active?: string;
  owned: Record<string, OwnedElement>;
  /** Ultimate charge per element, 0..100. */
  charge: Record<string, number>;
  settings: PlayerSettings;
  stats: PlayerStats;
}

function defaults(): PlayerData {
  return {
    v: DATA_VERSION,
    codexGiven: false,
    owned: {},
    charge: {},
    settings: { hud: true, shake: true, cinematic: true },
    stats: { casts: 0, ultimates: 0, evolutions: 0, purchases: 0, fusions: 0 },
  };
}

/** Upgrades older save layouts. Add a case per future DATA_VERSION bump. */
function migrate(raw: Partial<PlayerData> & { v?: number }): PlayerData {
  const base = defaults();
  const data: PlayerData = {
    ...base,
    ...raw,
    owned: { ...(raw.owned ?? {}) },
    charge: { ...(raw.charge ?? {}) },
    settings: { ...base.settings, ...(raw.settings ?? {}) },
    stats: { ...base.stats, ...(raw.stats ?? {}) },
    v: DATA_VERSION,
  };
  for (const [id, el] of Object.entries(data.owned)) {
    data.owned[id] = { stage: Math.min(5, Math.max(1, Math.floor(el?.stage ?? 1))), since: el?.since ?? 0 };
  }
  if (data.active && !data.owned[data.active]) data.active = Object.keys(data.owned)[0];
  return data;
}

const cache = new Map<string, PlayerData>();
const dirty = new Set<string>();

/** Returns the (cached) persistent record for a player. */
export function getData(player: Player): PlayerData {
  let data = cache.get(player.id);
  if (data) return data;
  data = defaults();
  try {
    const raw = player.getDynamicProperty(DATA_KEY);
    if (typeof raw === "string" && raw.length > 0) data = migrate(JSON.parse(raw));
  } catch (e) {
    log(`could not read data for ${player.name}, starting fresh:`, e);
  }
  cache.set(player.id, data);
  return data;
}

/** Marks data as changed; it is written within a second (or now with `flush`). */
export function touch(player: Player, flush = false): void {
  dirty.add(player.id);
  if (flush) save(player);
}

function save(player: Player, quiet = false): void {
  const data = cache.get(player.id);
  if (!data) return;
  try {
    player.setDynamicProperty(DATA_KEY, JSON.stringify(data));
    dirty.delete(player.id);
  } catch (e) {
    if (!quiet) log(`could not save data for ${player.name}:`, e);
  }
}

export function forget(playerId: string): void {
  cache.delete(playerId);
  dirty.delete(playerId);
}

/** Resets a player's progress (used by the operator-only reset). */
export function resetData(player: Player): PlayerData {
  const fresh = defaults();
  fresh.codexGiven = true;
  cache.set(player.id, fresh);
  touch(player, true);
  return fresh;
}

export function startPersistence(): void {
  system.runInterval(() => {
    if (dirty.size === 0) return;
    for (const player of world.getAllPlayers()) {
      if (dirty.has(player.id)) save(player);
    }
  }, 20);
  // Last-chance save; progression changes are already flushed immediately, so
  // this only matters for ultimate charge gained in the final second.
  world.beforeEvents.playerLeave.subscribe((ev) => {
    if (dirty.has(ev.player.id)) save(ev.player, true);
  });
  world.afterEvents.playerLeave.subscribe((ev) => forget(ev.playerId));
}
