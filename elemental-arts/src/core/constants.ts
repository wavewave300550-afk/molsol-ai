/** Shared identifiers. Everything the add-on registers lives under `elemarts:`. */
export const NS = "elemarts";

export const FX_FAMILY = "elemarts_fx";

export const ENTITY = {
  boulder: "elemarts:boulder",
  meteor: "elemarts:meteor",
  spike: "elemarts:rupture_spike",
  hand: "elemarts:earthen_grasp",
  armor: "elemarts:lithic_armor",
  plate: "elemarts:tectonic_plate",
  fissure: "elemarts:fissure",
  waterJet: "elemarts:water_jet",
  tidalWave: "elemarts:tidal_wave",
  greatWave: "elemarts:great_wave",
  riptide: "elemarts:riptide",
  aquaPrison: "elemarts:aqua_prison",
  maelstrom: "elemarts:maelstrom",
  geyser: "elemarts:geyser",
} as const;

export const PROP = {
  phase: "elemarts:phase",
  integrity: "elemarts:integrity",
  length: "elemarts:length",
  pitch: "elemarts:pitch",
} as const;

export const ITEM = {
  codex: "elemarts:codex",
} as const;

export const DATA_KEY = "elemarts:player_data";
export const DATA_VERSION = 1;

/** Ticks per second, for readability. */
export const TPS = 20;

export function log(...parts: unknown[]): void {
  console.warn(`[Elemental Arts] ${parts.map((p) => String(p)).join(" ")}`);
}
