/**
 * Central tuning values. Everything that positions or sizes the scene derives
 * from these numbers, so changing the grid here re-flows the whole world.
 */

export const GRID_CONFIG = {
  rows: 5,
  cols: 9,
  /** World units per tile edge. */
  tileSize: 2,
  /** Gap between neighbouring tiles; the darker bed shows through it. */
  tileGap: 0.14,
  /** Thickness of a tile block. */
  tileHeight: 0.34,
  /** Corner rounding of a tile block. */
  tileRadius: 0.12,
  /** Height of the raised bed the tiles sit on. */
  bedHeight: 0.28,
} as const;

export const CAMERA_CONFIG = {
  fov: 34,
  /** Downward tilt from the horizon, in degrees. 90 would be straight down. */
  pitchDeg: 54,
  near: 0.5,
  far: 400,
  /**
   * Fallback screen space (CSS pixels) kept free around the framed world.
   * At runtime the margins are measured from the HUD and the device's safe
   * areas, so no tile ever sits under UI or a notch.
   */
  marginPx: { top: 74, bottom: 78, left: 18, right: 18 },
} as const;

export const RENDER_CONFIG = {
  /** Upper bound on device pixels per CSS pixel (iPhones report 3). */
  maxPixelRatio: 2,
  /** The adaptive quality governor never drops below this. */
  minPixelRatio: 1,
  /** Frame time (ms) above which the governor lowers resolution. */
  slowFrameMs: 24,
  /** Frame time (ms) below which it may raise resolution again. */
  fastFrameMs: 15,
  shadowMapSize: 2048,
  /** Blur radius for the PCF shadow filter. Higher is softer. */
  shadowRadius: 3.5,
  exposure: 1.06,
} as const;

export const INTERACTION_CONFIG = {
  /** How far a hovered or selected tile rises, in world units. */
  hoverLift: 0.14,
  /** Pointer movement (px) beyond which a press counts as a drag, not a tap. */
  tapSlop: 10,
  /** Higher is snappier. Used for exponential smoothing of highlight states. */
  smoothing: 14,
} as const;

/** Seed for all decoration placement so the scene is identical on every load. */
export const SCENERY_SEED = 20261130;

/** Bloom Energy: the resource plants are bought with. */
export const ECONOMY_CONFIG = {
  /** Energy in the bank when a game starts. */
  startingEnergy: 200,
  bud: {
    /** Energy each collected Bloom bud adds. */
    value: 25,
    /** Seconds between buds appearing over the lawn. */
    interval: 7,
    /** Seconds an uncollected bud lasts before it fades away. */
    lifetime: 12,
  },
} as const;
