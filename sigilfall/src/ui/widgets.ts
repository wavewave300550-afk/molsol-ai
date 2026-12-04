/** Small shared UI fragments (HTML strings) used across screens. */
import { MAX_STARS } from '../data/balance';
import { getHero } from '../data/heroes';
import { ITEMS, type ItemId } from '../data/items';
import { RACE_INFO, type Race } from '../data/races';
import { fmt } from './dom';
import { ICON, ITEM_ICON, ITEM_RARITY, RACE_ICON } from './icons';

export function raceIcon(r: Race): string {
  return `<span class="race-ic" style="--rc:${RACE_INFO[r].color}" title="${RACE_INFO[r].name}">${RACE_ICON[r]}</span>`;
}

export function raceChip(r: Race): string {
  return `<span class="race-chip" style="--rc:${RACE_INFO[r].color}">${raceIcon(r)}${RACE_INFO[r].name}</span>`;
}

export function stars(n: number, max = MAX_STARS): string {
  return `<span class="stars">${Array.from({ length: max }, (_, i) => (i < n ? '★' : '<span class="off">★</span>')).join('')}</span>`;
}

/** Reward / item tile. `id` may be an item id or 'exp'. */
export function itemTile(id: ItemId | 'exp', amount: number, tag = '', delay = 0): string {
  const rar = ITEM_RARITY[id] ?? 'common';
  const name = id === 'exp' ? 'Account EXP' : ITEMS[id].name;
  return `<div class="tile rar-${rar}" title="${name}" style="animation-delay:${delay}ms">${tag ? `<span class="tag ${tag === 'NEW' ? 'new' : 'first'}">${tag}</span>` : ''}<div class="ti">${ITEM_ICON[id]}</div><span class="tq">${id === 'exp' ? '' : '×'}${fmt(amount)}</span></div>`;
}

/** Hero tile; the portrait is filled in afterwards via `img[data-hero]`. */
export function heroTile(id: string, tag = '', label = '', delay = 0): string {
  const h = getHero(id);
  return `<div class="tile hero" style="--rc:${RACE_INFO[h.race].color};animation-delay:${delay}ms" title="${h.name}">${tag ? `<span class="tag ${tag === 'NEW' ? 'new' : 'first'}">${tag}</span>` : ''}<div class="ti"><img data-hero="${id}" alt=""></div><span class="tq">${label || h.name.split(' ')[0]}</span></div>`;
}

export function sec(title: string, icon = ''): string {
  return `<div class="sec">${icon}${title}</div>`;
}

export const closeBtn = (cls = 'close') => `<button class="icon-btn light sm ${cls}" data-a="close" aria-label="Close">${ICON.close}</button>`;
