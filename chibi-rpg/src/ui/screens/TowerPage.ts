import { getEnemy } from '../../data/roster';
import { TOWER_FLOOR_COUNT, towerFloor } from '../../data/test/testStages';
import type { GameContext, PageView } from '../../game/context';
import { h, pressable } from '../dom';
import { icon, raceIcon } from '../icons';
import { foeChips } from './common';
import { teamButton } from './TeamModal';

/** Separate tower-climb mode: one floor after another. */
export function createTowerPage(ctx: GameContext): PageView {
  const el = h('div', { class: 'page' });
  const panel = h('div', { class: 'panel page-panel' });
  const highest = () => ctx.save.get().towerHighest;
  panel.append(h('div', { class: 'ribbon purple', text: `Tower · Best ${highest()}F` }));

  let selected = Math.min(TOWER_FLOOR_COUNT, highest() + 1);
  const list = h('div', { class: 'floor-list' });
  const info = h('div', { class: 'stage-info' });
  const cta = h('div', { class: 'cta-row' });

  const render = () => {
    list.innerHTML = '';
    for (let f = TOWER_FLOOR_COUNT; f >= 1; f--) {
      const stage = towerFloor(f);
      const done = f <= highest();
      const open = f <= highest() + 1;
      const boss = stage.enemies.some((e) => e.boss);
      const row = h('button', { class: `floor ${done ? 'cleared' : ''} ${open ? '' : 'locked disabled'} ${boss ? 'boss' : ''} ${f === selected ? 'selected' : ''}` });
      row.append(h('span', { class: 'num', text: `${f}F` }));
      const races = h('span', { class: 'races' });
      for (const e of stage.enemies) races.insertAdjacentHTML('beforeend', raceIcon(getEnemy(e.enemyId).race));
      row.append(races, h('span', { class: 'lv', html: `<small>Lv.</small>${stage.enemyLevel}` }));
      row.append(h('span', { class: 'state', html: done ? icon('check') : open ? icon('sparkle') : icon('lock') }));
      pressable(row, () => {
        selected = f;
        render();
      });
      list.append(row);
    }
    const stage = towerFloor(selected);
    info.innerHTML = '';
    info.append(
      h('div', { class: 'row' }, h('span', { class: 'title', text: `Floor ${selected}` }), h('span', { class: 'lv', html: `<small>Enemy Lv.</small>${stage.enemyLevel}` })),
      foeChips(stage),
    );
    cta.innerHTML = '';
    const open = selected <= highest() + 1;
    const btn = h('button', { class: `btn btn-purple btn-big ${open ? '' : 'disabled'}`, html: `${icon('tower')}<span>${open ? 'Challenge' : 'Locked'}</span>` });
    pressable(btn, () => ctx.startBattle(stage), 'confirm');
    cta.append(teamButton(ctx), btn);
    requestAnimationFrame(() => list.querySelector('.selected')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  };

  render();
  panel.append(list, info, cta);
  el.append(panel);
  return { el };
}
