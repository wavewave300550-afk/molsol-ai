/**
 * The scene's colour palette. Every colour lives here, which keeps the look
 * consistent and makes it easy to try a new mood (dusk, autumn) later.
 *
 * Identity: butter-cream cottage, berry-red roof, teal accents, honey wood,
 * fresh lawn greens and pink/yellow/lilac flowers.
 */
export const PALETTE = {
  sky: 0xc4ecff,
  fog: 0xd3efd5,

  // Lights
  sun: 0xfff1d8,
  hemiSky: 0xdff3ff,
  hemiGround: 0x9cc46c,
  fill: 0xcfe6ff,

  // Ground and lawn
  meadow: 0xa3da63,
  meadowLight: 0xb8e573,
  meadowShade: 0x8bc757,
  wildGrass: 0x7cc061,
  wildGrassDeep: 0x63ad5c,
  tileLight: 0xa9e86f,
  tileDark: 0x86d256,
  tileHover: 0xe4ffaa,
  tileSelected: 0xfbffc4,
  bed: 0x4b973a,
  curb: 0xf3e7cf,
  curbShade: 0xe0cfb0,
  grassTuftBase: 0x5aa83f,
  grassTuftTip: 0xa6e06b,

  // Dirt and stone
  dirt: 0xe8c08a,
  dirtDark: 0xd1a46b,
  dirtTrail: 0xe3bb84,
  pebble: 0xcab89a,
  flagstones: [0xeae2d3, 0xdcd4c4, 0xe4d9c6, 0xd2cabb] as readonly number[],
  rock: 0xc9c4d6,
  rockLight: 0xe1dcea,
  moss: 0x8cc35a,

  // House
  wall: 0xfff0cc,
  trim: 0xffffff,
  roof: 0xe25a6e,
  roofLight: 0xea6679,
  roofDark: 0xc64459,
  accent: 0x2fb3a5,
  accentDark: 0x23948a,
  window: 0xa6e3ff,
  windowShine: 0xeefaff,
  doorKnob: 0xffcf3f,
  lantern: 0xffe28a,
  chimney: 0xd5745a,
  foundation: 0xd9ccb7,
  gutter: 0xe9ecef,
  doormat: 0xd8664f,

  // Wood
  deck: 0xdca067,
  deckDark: 0xc4874f,
  wood: 0xe8b574,
  woodDark: 0xc98c50,
  trunk: 0x9a6640,
  trunkDark: 0x7d4f31,

  // Foliage (bottom → top gradients)
  leafBottom: 0x3f9a3e,
  leafTop: 0x9fdc62,
  leafAltBottom: 0x2f8a4a,
  leafAltTop: 0x7fd06a,
  blossomBottom: 0xe07aa6,
  blossomTop: 0xffd6e8,
  pineBottom: 0x2f7f55,
  pineTop: 0x5cb56c,
  hedgeBottom: 0x3b8f3e,
  hedgeTop: 0x86cc5c,
  hydrangea: [0x7f9cff, 0xf07cc0, 0xb48cff] as readonly number[],
  rose: 0xff5c86,
  roseLight: 0xff9bb4,

  // Flowers
  petals: [0xff7eb6, 0xffd93b, 0xb98cff, 0xffffff, 0xff9a5a, 0xff6b6b] as readonly number[],
  flowerCenter: 0xffb02e,
  stem: 0x4a9e3a,
  leaf: 0x5bb548,

  // Garden objects
  terracotta: 0xe2865c,
  terracottaDark: 0xc96d46,
  soil: 0x7a5236,
  water: 0x8fdcff,
  mailbox: 0x2fb3a5,
  mailboxFlag: 0xff5a5a,
  can: 0x5aa9e6,
  stoneLight: 0xf1ebe0,

  // Life
  butterflies: [0xffb347, 0xff7eb6, 0x8ecbff] as readonly number[],
  smoke: 0xffffff,

  // Interaction markers (unlit, so they stay vivid under any lighting)
  hoverRing: 0xffffff,
  selectMarker: 0xffc832,
  ripple: 0xfff3b0,
} as const;
