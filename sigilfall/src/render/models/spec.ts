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
}

export interface HumanoidSpec {
  rig: 'humanoid';
  build: 'small' | 'slim' | 'normal' | 'broad' | 'hulk';
  skin: Color;
  eyes?: Color;
  eyeGlow?: boolean;
  face?: 'hero' | 'stern' | 'fierce' | 'gentle' | 'skull' | 'none';
  hair?: { style: 'spiky' | 'long' | 'ponytail' | 'short' | 'mane' | 'topknot' | 'wild' | 'slick' | 'none'; color: Color };
  ears?: 'elf' | 'wolf' | 'bear' | 'goblin' | 'fin';
  horns?: { style: 'dragon' | 'demon' | 'ram' | 'antler' | 'crystal'; color: Color };
  snout?: 'dragon' | 'none';
  beard?: { style: 'full' | 'goatee' | 'braided'; color: Color };
  helm?: { style: 'knight' | 'winged' | 'dragon' | 'hood' | 'wizard' | 'crown' | 'circlet' | 'kabuto' | 'halo' | 'bandana' | 'tricorn'; color: Color; trim?: Color };
  torso: { style: 'plate' | 'robe' | 'leather' | 'coat' | 'bare' | 'kimono' | 'rags'; color: Color; trim?: Color; accent?: Color };
  shoulders?: { style: 'plate' | 'spiked' | 'fur' | 'round' | 'feather' | 'crystal' | 'skull'; color: Color; trim?: Color };
  arms: { color: Color; gauntlet?: Color };
  legs: { color: Color; boots: Color; skirt?: Color };
  belt?: Color;
  cape?: { color: Color; inner?: Color; tattered?: boolean; long?: boolean };
  wings?: { style: 'feather' | 'bat' | 'dragon' | 'crystal' | 'spirit'; color: Color; tip?: Color };
  tail?: { style: 'dragon' | 'wolf' | 'lion' | 'spirit'; color: Color };
  ghostly?: boolean; // translucent body, wisp instead of legs
  shards?: Color; // orbiting rift crystals
  glow: Color; // eye / rune emissive colour
  weaponR?: WeaponSpec;
  weaponL?: WeaponSpec;
  /** misc extras */
  extras?: Array<'scarf' | 'lavaCracks' | 'bones' | 'chains' | 'mask' | 'satchel' | 'quiver' | 'beads' | 'gem' | 'collar'>;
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
