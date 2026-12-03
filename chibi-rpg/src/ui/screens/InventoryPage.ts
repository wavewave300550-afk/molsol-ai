import type { GameContext, PageView } from '../../game/context';
import { h } from '../dom';
import { icon } from '../icons';

/** Inventory shell: no item types exist yet in this phase. */
export function createInventoryPage(ctx: GameContext): PageView {
  ctx.hub.bounceChest();
  const el = h('div', { class: 'page' });
  const panel = h('div', { class: 'panel page-panel' });
  panel.append(h('div', { class: 'ribbon mint', text: 'Inventory' }));
  const slots = h('div', { class: 'slots' });
  for (let i = 0; i < 10; i++) slots.append(h('div', { class: 'slot' }));
  panel.append(slots, h('div', { style: { height: '0.7rem' } }), h('div', { class: 'notice', html: `${icon('inventory')}<span>ยังไม่มีไอเทม<br><small>ระบบไอเทมจะถูกเพิ่มในเฟสถัดไป</small></span>` }));
  el.append(panel);
  return { el };
}
