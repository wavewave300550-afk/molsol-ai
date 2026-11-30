/**
 * The scene's colour palette. Keeping every colour here makes it easy to tune
 * the mood (or add a night/autumn theme later) without hunting through props.
 */
export const PALETTE = {
  sky: 0xbfe8ff,
  fog: 0xcdeccf,

  // Lights
  sun: 0xfff3dc,
  hemiSky: 0xd8f0ff,
  hemiGround: 0x9bc26a,

  // Ground and lawn
  meadow: 0x9ed65f,
  meadowLight: 0xb4e06d,
  meadowShade: 0x86c455,
  wildGrass: 0x6fb85a,
  wildGrassDeep: 0x5aa458,
  tileLight: 0x95dd62,
  tileDark: 0x7aca4f,
  tileHover: 0xd9ff9e,
  tileSelected: 0xf3ffb0,
  bed: 0x4a9438,
  curb: 0xf1e4c8,
  curbShade: 0xe2d0ad,
  grassTuft: 0x6cbf45,

  // Enemy path
  dirt: 0xe9c48a,
  dirtDark: 0xd4a86b,
  dirtPatch: 0xe0b578,
  pebble: 0xc9b597,

  // House
  wall: 0xfff4dd,
  wallTrim: 0xffffff,
  roof: 0xff7158,
  roofDark: 0xe0533f,
  door: 0x9a5b34,
  doorKnob: 0xffcf3f,
  window: 0x9fe4ff,
  chimney: 0xc96a4a,
  foundation: 0xd9cbb3,
  deck: 0xd99c5e,
  stone: 0xe8dfcf,
  mailbox: 0x4aa3ff,

  // Fences and wood
  fence: 0xeab878,
  fenceDark: 0xcf9658,
  trunk: 0x9b6640,
  sign: 0xf1c27d,

  // Plants
  leaf: 0x5cc14a,
  leafLight: 0x7fd65a,
  leafDark: 0x3f9e3f,
  pine: 0x3f9e5a,
  pineDark: 0x2f8650,
  petals: [0xff7eb6, 0xffd93b, 0xb98cff, 0xffffff, 0xff9a5a] as readonly number[],
  flowerCenter: 0xffb02e,
  stem: 0x4a9e3a,

  // Interaction markers (unlit, so they stay vivid under any lighting)
  hoverRing: 0xffffff,
  selectMarker: 0xffd23f,
  laneGuide: 0xffffff,
  rock: 0xc8c3d6,
  rockShade: 0xa9a3bd,
} as const;
