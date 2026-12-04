import type { CellCoord } from "../grid/GridLayout.ts";
import type { TileRecord } from "../grid/GridModel.ts";
import type { EnergyReason } from "../economy/BloomBank.ts";
import type { SeedRefusal } from "../economy/SeedShop.ts";
import type { PlantRejection, ProjectileKind } from "../plants/types.ts";

/** A wave of a level, as announced to the UI. */
export interface WaveInfo {
  /** 1-based. */
  wave: number;
  waves: number;
  big: boolean;
  final: boolean;
  /** Enemies in this wave. */
  count: number;
}

/** Where the game flow is: picking a level, playing, paused, or at a level's end. */
export type SessionState = "menu" | "playing" | "paused" | "won" | "lost";

/** How a won level went. */
export interface LevelResult {
  levelId: string;
  number: number;
  /** 1–3 flowers. */
  stars: number;
  plantsLost: number;
  defeated: number;
  /** Bloom Energy gathered during the level. */
  gathered: number;
  /** Seconds played (pauses excluded). */
  time: number;
  /** First time this level was won. */
  firstClear: boolean;
  /** Beat the previous best flowers. */
  improved: boolean;
  /** The level this win unlocked, if any. */
  unlocked: string | null;
  /** The plant (species id) this win earned, if any (first wins only). */
  plant: string | null;
}

/**
 * Every event the game can emit. Add new entries here as systems arrive
 * (e.g. "enemy:spawned", "wave:started").
 */
export interface GameEvents {
  /** The tile under the pointer changed. `null` when the pointer leaves the field. */
  "tile:hover": { cell: CellCoord | null; tile: TileRecord | null };
  /** A tile was chosen by click, tap or keyboard. `null` clears the selection. */
  "tile:select": { cell: CellCoord | null; tile: TileRecord | null; source: "pointer" | "keyboard" };
  /** A seed card was picked up (ready to plant) or put down (`null`). */
  "seed:armed": { speciesId: string | null };
  /** The shovel was picked up (true) or put back (false). */
  "shovel:armed": { armed: boolean };
  /** A plant was put in the ground. */
  "plant:placed": { tile: TileRecord; speciesId: string };
  /** Planting was refused, e.g. because the tile is taken. */
  "plant:rejected": { tile: TileRecord | null; speciesId: string; reason: PlantRejection };
  /** The player tapped a planted plant. */
  "plant:poked": { tile: TileRecord; speciesId: string };
  /** An enemy climbed out of the ground at the right edge of its lane. */
  "enemy:spawned": { id: number; speciesId: string; row: number };
  /** An enemy walked all the way to the house end of its lane. */
  "enemy:reachedHouse": { id: number; speciesId: string; row: number };
  /** An enemy left the scene (after reaching the house, being defeated, or cleared). */
  "enemy:removed": { id: number; speciesId: string; row: number };
  /** A plant released a Bloom bud of energy (it still has to be collected). */
  "plant:produced": { plantId: number; speciesId: string; row: number; amount: number };
  /** A plant released a shot. */
  "plant:attack": { plantId: number; row: number; speciesId: string; kind: ProjectileKind; x: number };
  /** A plant took damage (amount only; never shown on screen). */
  "plant:damaged": { tile: TileRecord; speciesId: string; amount: number };
  /** A plant was defeated (its death animation is starting). */
  "plant:died": { tile: TileRecord; speciesId: string };
  /** An enemy's jaws closed on a plant. */
  "enemy:bite": { id: number; row: number; plantId: number };
  /** A projectile struck an enemy. */
  "projectile:hit": { enemyId: number; row: number; x: number; kind: ProjectileKind; killed: boolean };
  /** An enemy took damage (amount only; never shown on screen). */
  "enemy:damaged": { id: number; row: number; amount: number };
  /** An enemy was defeated (its death animation is starting). */
  "enemy:died": { id: number; speciesId: string; row: number; cause?: "swallowed" };
  /** An enemy flew into its permanent rage (the Diva losing her wig). */
  "enemy:enraged": { id: number; speciesId: string; row: number; x: number; tantrum: number };
  /** A sticky hit slowed an enemy (`fresh` false: it was already slowed and only topped up). */
  "enemy:slowed": { id: number; row: number; fresh: boolean };
  /** A footfall (`stomp` for an angry stamp). Audio only. */
  "enemy:step": { id: number; speciesId: string; x: number; stomp: boolean };
  /** Something an enemy lost (the Diva's wig, her bag) landed on the lawn. Audio only. */
  "enemy:dropped": { id: number; speciesId: string; item: string; x: number };
  /** A thorny plant pricked the enemy biting it. */
  "plant:reflected": { plantId: number; enemyId: number; speciesId: string; enemySpeciesId: string; row: number; x: number; amount: number };
  /** A single-use plant lit its fuse. */
  "plant:ignited": { plantId: number; speciesId: string; row: number; x: number; fuse: number };
  /** A single-use plant burst, damaging every enemy in reach. */
  "plant:burst": { plantId: number; speciesId: string; row: number; col: number; x: number; hits: number; defeated: number };
  /** The shovel dug a plant up (its tile is free again). */
  "plant:uprooted": { tile: TileRecord; speciesId: string };
  /** A boomerang shot turned at the far end of its flight. */
  "projectile:turned": { row: number; x: number; kind: ProjectileKind };
  /** A boomerang shot came home; `caught` when its plant was still there to catch it. */
  "projectile:returned": { plantId: number; row: number; x: number; kind: ProjectileKind; caught: boolean };
  /** A devouring plant lunged at a zombie. */
  "plant:lunged": { plantId: number; enemyId: number; speciesId: string; row: number; x: number };
  /** ...and swallowed it whole (it now digests). */
  "plant:devoured": { plantId: number; enemyId: number; speciesId: string; enemySpeciesId: string; row: number; x: number; digest: number };
  /** Digestion is over: the burp. */
  "plant:burped": { plantId: number; speciesId: string; row: number; x: number };
  /** A shy plant folded up behind its shield; the shockwave shoved `pushed` zombies back. */
  "plant:sheltered": { plantId: number; speciesId: string; row: number; x: number; pushed: number; shield: number };
  /** A bite bounced off a shield. */
  "plant:blocked": { plantId: number; enemyId: number; speciesId: string; row: number; x: number };
  /** A leaper took off over a plant. */
  "enemy:vaulted": { id: number; speciesId: string; row: number; x: number; over: string };
  /** ...and crash-landed. */
  "enemy:landed": { id: number; speciesId: string; row: number; x: number };
  /** A zombie was shoved back by a shockwave. */
  "enemy:pushed": { id: number; speciesId: string; row: number; x: number };
  /** The Bloom Energy balance changed (never negative). */
  "energy:changed": { balance: number; delta: number; reason: EnergyReason };
  /** A Bloom bud appeared over the lawn (world position of where it will hover). */
  "bloom:spawned": { id: number; x: number; z: number };
  /** The player grabbed a Bloom bud; it is flying to the energy counter. */
  "bloom:collected": { id: number; value: number };
  /** A collected bud reached the counter and its energy was added. */
  "bloom:banked": { id: number; value: number };
  /** A Bloom bud nobody collected faded away. */
  "bloom:expired": { id: number };
  /** A seed was paid for: the plant is in the ground and the card starts regrowing. */
  "seed:purchased": { speciesId: string; cost: number; tile: TileRecord };
  /** A seed card could not be used (not enough energy, or still regrowing). */
  "seed:refused": { speciesId: string; reason: SeedRefusal; cost: number; balance: number };
  /** A seed card finished regrowing. */
  "seed:ready": { speciesId: string };
  /** A big wave will arrive in a few seconds: time to brace. */
  "wave:incoming": WaveInfo;
  /** A wave's first enemy is arriving. */
  "wave:started": WaveInfo;
  /** The level's last enemy has arrived (it is won once they are all defeated). */
  "wave:allArrived": { total: number };
  /** The game flow moved: level select, playing, paused, or a level's end. */
  "session:state": { state: SessionState; levelId: string | null };
  /** A level began (fresh lawn, starting energy, preparation time running). */
  "level:started": { levelId: string; number: number; name: string };
  /**
   * The level has just been decided (the last zombie fell, or one reached the
   * house). The result screen follows after a short beat.
   */
  "level:ending": { levelId: string; result: "won" | "lost"; row: number | null };
  /** Every enemy of the level arrived and was defeated. */
  "level:won": LevelResult;
  /** An enemy reached the house. */
  "level:lost": { levelId: string; number: number; defeated: number };
}
