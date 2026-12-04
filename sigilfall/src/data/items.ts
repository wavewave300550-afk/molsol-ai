/** Inventory items. Hero-specific shards live on the hero record, not here. */
export type ItemId = 'starstone' | 'gold' | 'scroll' | 'tome_s' | 'tome_l' | 'prism';

export interface ItemDef {
  id: ItemId;
  name: string;
  desc: string;
  category: 'currency' | 'consumable' | 'material';
  color: string;
  usable?: boolean;
}

export const ITEMS: Record<ItemId, ItemDef> = {
  starstone: { id: 'starstone', name: 'Starstone', desc: 'Crystallised starlight. 100 Starstones perform one summon at the Astral Altar.', category: 'currency', color: '#7ff3ff' },
  gold: { id: 'gold', name: 'Gold', desc: 'Elderwyn crowns. Spent on awakening heroes.', category: 'currency', color: '#ffd45a' },
  scroll: { id: 'scroll', name: 'Summon Scroll', desc: 'A sealed astral contract. Performs one summon without spending Starstones.', category: 'currency', color: '#ff9ae6' },
  tome_s: { id: 'tome_s', name: 'Tome of Insight', desc: 'Read to gain account EXP equal to 25% of your next level.', category: 'consumable', color: '#8fd8ff', usable: true },
  tome_l: { id: 'tome_l', name: 'Grand Tome of Insight', desc: 'Read to gain account EXP equal to 100% of your next level.', category: 'consumable', color: '#c49aff', usable: true },
  prism: { id: 'prism', name: 'Prism Shard', desc: 'Universal sigil shard. Substitutes for any hero\'s shards when awakening.', category: 'material', color: '#ffe27a' },
};

export const ITEM_ORDER: ItemId[] = ['starstone', 'gold', 'scroll', 'tome_l', 'tome_s', 'prism'];
