import type { GameContext, PageView } from '../../game/context';
import { h } from '../dom';
import { icon } from '../icons';

/**
 * Summon page shell. Rates and the summon flow are intentionally not defined
 * in this phase.
 */
export function createSummonPage(_ctx: GameContext): PageView {
  const el = h('div', { class: 'page' });
  const panel = h('div', { class: 'panel page-panel' });
  panel.append(h('div', { class: 'ribbon purple', text: 'Summon' }));
  const banner = h('div', { class: 'banner' });
  banner.append(
    h('div', { class: 'glint' }),
    h('div', { class: 'big', text: 'Starlight Portal' }),
    h('span', { class: 'ssr', text: 'ALL CHARACTERS SSR' }),
  );
  const note = h('div', { class: 'notice', html: `${icon('sparkle')}<span>ระบบอัญเชิญจะเปิดในเฟสถัดไป<br><small>ยังไม่ได้กำหนดเรตอัญเชิญในเวอร์ชันนี้</small></span>` });
  panel.append(banner, h('div', { style: { height: '0.7rem' } }), note);
  el.append(panel);
  return { el };
}
