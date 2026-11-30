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
   * Screen space (CSS pixels) kept free around the framed world so the HUD
   * never covers a tile. The top band is where a future seed tray and
   * counters will go; the bottom band holds the tile read-out.
   */
  marginPx: { top: 74, bottom: 78, left: 18, right: 18 },
} as const;

export const RENDER_CONFIG = {
  maxPixelRatio: 2,
  shadowMapSize: 2048,
  /** Blur radius for the PCF shadow filter. Higher is softer. */
  shadowRadius: 3,
  exposure: 1.05,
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
