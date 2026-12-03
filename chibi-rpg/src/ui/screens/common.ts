import type { RaceId, SkillNumbers, StageDef } from '../../core/types';
import { getEnemy } from '../../data/roster';
import { RACES } from '../../data/races';
import { h } from '../dom';
import { raceIcon } from '../icons';

export function raceChip(race: RaceId, label?: string): HTMLElement {
  return h('span', { class: 'chip', html: `${raceIcon(race)}<span>${label ?? RACES[race].name}</span>` });
}

/** Enemy line-up as race chips (helps planning race advantage). */
export function foeChips(stage: StageDef): HTMLElement {
  const wrap = h('div', { class: 'foes' });
  const counts = new Map<string, number>();
  for (const e of stage.enemies) counts.set(e.enemyId + (e.boss ? '*' : ''), (counts.get(e.enemyId + (e.boss ? '*' : '')) ?? 0) + 1);
  for (const [key, n] of counts) {
    const boss = key.endsWith('*');
    const def = getEnemy(boss ? key.slice(0, -1) : key);
    wrap.append(raceChip(def.race, `${boss ? '👑 ' : ''}${def.name}${n > 1 ? ` ×${n}` : ''}`));
  }
  return wrap;
}

/** Fills `{key}` placeholders with numbers from the balance sheet. */
export function fillDescription(template: string, numbers: SkillNumbers): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => (numbers[k] !== undefined ? String(numbers[k]) : `{${k}}`));
}

export function pageTitle(text: string, ribbon: string, sub?: string): HTMLElement {
  const wrap = h('div', { class: 'page-title' });
  wrap.append(h('div', { class: `ribbon ${ribbon}`, text }));
  if (sub) wrap.append(h('div', { class: 'sub', text: sub }));
  return wrap;
}
