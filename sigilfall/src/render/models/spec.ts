/**
 * Plain-data description of a procedural miniature. Data files describe characters with
 * this; the model builders turn it into a rigged three.js hierarchy. Gameplay never reads
 * it, so final character art can replace a spec without touching combat data.
 */
export type Color = number;

export type WeaponType =
  | 'sword' | 'greatsword' | 'katana' | 'axe' | 'hammer' | 'spear' | 'lance' | 'staff' | 'bow'
  | 'scythe' | 'dagger' | 'shield' | 'tome' | 'lantern' | 'orb' | 'claws' | 'talisman' | 'riftblade'
  | 'cutlass' | 'halberd' | 'club' | 'none';

export interface WeaponSpec {
  type: WeaponType;
  color: Color; // blade / main material
  accent?: Color; // hilt / trim
  glow?: Color; // emissive runes / edge
  scale?: number;
  /** design variant, e.g. staff: 'star' | 'sun' | 'moon' | 'totem' | 'crozier' | 'flame'; hammer: 'totem'; shield: 'lion' */
  variant?: string;
}

/** Signature costume / prop pieces (each hero gets one or two that make the silhouette). */
export type Extra =
  | 'scarf' | 'lavaCracks' | 'bones' | 'chains' | 'mask' | 'satchel' | 'quiver' | 'beads' | 'gem' | 'collar'
  // signature pieces
  | 'sigil' // glowing Sigilbearer mark on the left hand
  | 'strawHat' // sandogasa slung on the back
  | 'bandages' // wrapped forearms
  | 'bearPelt' // bear-head pelt worn over head & shoulders
  | 'kitsune' // fox mask on the side of the head (with 'mask')
  | 'ofuda' // floating paper talismans
  | 'moon' // black crescent moon orbiting the wearer
  | 'sunburst' // radiant sun halo behind the head
  | 'lionMantle' // lion-mane fur mantle + lion pauldron
  | 'tabard' // long heraldic tabard panel
  | 'furCollar'
  | 'loincloth'
  | 'mantle' // short shoulder cape
  | 'feathers' // feather ornaments
  | 'bell' // sunken bell ornament
  | 'stars' // constellation sparkles
  | 'crest' // glowing chest crest / emblem
  | 'tusks'
  | 'warpaint'
  | 'coatTails' // long split coat tails (spring panels)
  | 'hood' // cloth hood down on the back
  | 'pouches';

export interface HumanoidSpec {
  rig: 'humanoid';
  build: 'small' | 'slim' | 'normal' | 'broad' | 'hulk';
  skin: Color;
  eyes?: Color;
  eyeGlow?: boolean;
  face?: 'hero' | 'stern' | 'fierce' | 'gentle' | 'skull' | 'none';
  hair?: {
    style: 'spiky' | 'long' | 'ponytail' | 'short' | 'mane' | 'topknot' | 'wild' | 'slick' | 'none';
    color: Color;
    /** secondary colour: streak / tips */
    tip?: Color;
    /** glowing (HDR) tips, e.g. a fire mane */
    glowTips?: boolean;
  };
  ears?: 'elf' | 'wolf' | 'bear' | 'goblin' | 'fin';
  horns?: { style: 'dragon' | 'demon' | 'ram' | 'antler' | 'crystal'; color: Color };
  snout?: 'dragon' | 'none';
  beard?: { style: 'full' | 'goatee' | 'braided'; color: Color };
  helm?: { style: 'knight' | 'winged' | 'dragon' | 'hood' | 'wizard' | 'crown' | 'circlet' | 'kabuto' | 'halo' | 'bandana' | 'tricorn' | 'mitre' | 'greathelm' | 'visor'; color: Color; trim?: Color; plume?: Color };
  torso: { style: 'plate' | 'robe' | 'leather' | 'coat' | 'bare' | 'kimono' | 'rags'; color: Color; trim?: Color; accent?: Color };
  shoulders?: { style: 'plate' | 'spiked' | 'fur' | 'round' | 'feather' | 'crystal' | 'skull' | 'lion'; color: Color; trim?: Color; /** only one side: the weapon arm (R) or shield arm (L) */ side?: 'R' | 'L' };
  arms: { color: Color; gauntlet?: Color };
  legs: { color: Color; boots: Color; skirt?: Color; /** boot style */ feet?: 'boot' | 'sneaker' | 'greave' | 'sandal' | 'claw' };
  belt?: Color;
  cape?: { color: Color; inner?: Color; tattered?: boolean; long?: boolean };
  wings?: { style: 'feather' | 'bat' | 'dragon' | 'crystal' | 'spirit'; color: Color; tip?: Color; /** scarred / notched */ scarred?: boolean };
  tail?: { style: 'dragon' | 'wolf' | 'lion' | 'spirit'; color: Color; count?: number };
  ghostly?: boolean; // spectral body, wisp instead of legs
  shards?: Color; // orbiting rift crystals
  glow: Color; // eye / rune emissive colour
  weaponR?: WeaponSpec;
  weaponL?: WeaponSpec;
  /** misc extras / signature pieces */
  extras?: Extra[];
  /** bare one arm (kimono slipped off the shoulder) */
  bareArm?: 'R' | 'L';
  /** design accent colour for embroidery / secondary trims */
  accent2?: Color;
}

export interface QuadrupedSpec {
  rig: 'quadruped';
  kind: 'wolf' | 'drake' | 'boar';
  body: Color;
  belly: Color;
  accent: Color; // mane / spines / crest
  eyes: Color;
  horns?: Color;
  wings?: Color;
  armor?: Color;
  glow: Color;
}

export interface FloaterSpec {
  rig: 'floater';
  kind: 'wisp' | 'eye' | 'lantern';
  body: Color;
  accent: Color;
  glow: Color;
}

export type ModelSpec = (HumanoidSpec | QuadrupedSpec | FloaterSpec) & {
  /** overall size multiplier of the miniature */
  size?: number;
  /** base (miniature plinth) rim colour */
  baseRim?: Color;
};
