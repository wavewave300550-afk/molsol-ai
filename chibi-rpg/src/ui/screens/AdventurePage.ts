import type { StageDef } from '../../core/types';
import { ADVENTURE_CHAPTERS } from '../../data/test/testStages';
import type { GameContext, PageView } from '../../game/context';
import { h, pressable } from '../dom';
import { icon } from '../icons';
import { foeChips } from './common';
import { teamButton } from './TeamModal';

/** Main story: chapter stage path and stage details. */
export function createAdventurePage(ctx: GameContext): PageView {
  const chapter = ADVENTURE_CHAPTERS[0];
  const el = h('div', { class: 'page' });
  const panel = h('div', { class: 'panel page-panel' });
  panel.append(h('div', { class: 'ribbon gold', text: `${chapter.name} · ${chapter.subtitle}` }));

  const cleared = () => new Set(ctx.save.get().clearedStages);
  const isUnlocked = (i: number) => i === 0 || cleared().has(chapter.stages[i - 1].id);

  // default selection: first stage not yet cleared
  let selected = chapter.stages.findIndex((s) => !cleared().has(s.id));
  if (selected < 0) selected = chapter.stages.length - 1;

  const path = h('div', { class: 'stage-path' });
  const info = h('div', { class: 'stage-info' });
  const cta = h('div', { class: 'cta-row' });

  const renderPath = () => {
    path.innerHTML = '';
    chapter.stages.forEach((stage, i) => {
      const done = cleared().has(stage.id);
      const open = isUnlocked(i);
      const boss = stage.enemies.some((e) => e.boss);
      const dot = h('div', { class: `stage-dot ${done ? 'cleared' : ''} ${open ? '' : 'locked'} ${boss ? 'boss' : ''}`, text: stage.label });
      if (boss) dot.insertAdjacentHTML('afterbegin', `<span class="crown">${icon('crown')}</span>`);
      if (done) dot.insertAdjacentHTML('beforeend', `<span class="badge">${icon('check')}</span>`);
      else if (!open) dot.insertAdjacentHTML('beforeend', `<span class="badge">${icon('lock')}</span>`);
      const node = h('button', { class: `stage-node ${i === selected ? 'selected' : ''}`, attrs: { 'aria-label': `Stage ${stage.label}` } }, dot, h('span', { class: 'tag', text: boss ? 'BOSS' : stage.name.split(' ')[0] }));
      if (!open) node.classList.add('disabled');
      pressable(node, () => {
        selected = i;
        renderPath();
        renderInfo();
      }, 'tap');
      path.append(node);
    });
    requestAnimationFrame(() => path.querySelector('.selected')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }));
  };

  const renderInfo = () => {
    const stage: StageDef = chapter.stages[selected];
    const lv = ctx.save.get().accountLevel;
    info.innerHTML = '';
    info.append(
      h('div', { class: 'row' }, h('span', { class: 'title', text: `${stage.label}  ${stage.name}` }), h('span', { class: 'lv', html: `<small>Enemy Lv.</small>${stage.enemyLevel}` })),
      foeChips(stage),
      h('div', { class: 'hint', text: `ทีม Lv.${lv} (= เลเวลบัญชี) · เลือกโจมตีเผ่าที่ชนะทางได้ ×1.25` }),
    );
    cta.innerHTML = '';
    const open = isUnlocked(selected);
    const btn = h('button', { class: `btn btn-pink btn-big ${open ? '' : 'disabled'}`, html: `${icon('adventure')}<span>${open ? 'Battle!' : 'Locked'}</span>` });
    pressable(btn, () => ctx.startBattle(stage), 'confirm');
    cta.append(teamButton(ctx), btn);
  };

  renderPath();
  renderInfo();
  panel.append(path, info, cta);
  el.append(panel);
  return { el };
}
